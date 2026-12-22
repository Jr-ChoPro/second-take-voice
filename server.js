const http = require('node:http')
const {randomUUID} = require('node:crypto')
const {WebSocketServer} = require('ws')
const twilio = require('twilio')

const {scenes,greeting,prompt,feedback,keys}=require('./rehearsal')
async function coach(attempts, signal, scene=scenes.deadline) {
  const instruction=prompt(scene)
  const schema={type:'ARRAY',items:{type:'OBJECT',required:keys,properties:Object.fromEntries(keys.map(k=>[k,{type:'STRING'}]))}}
  const response = await fetch('https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-lite-latest:generateContent',{
    method:'POST',signal,headers:{'Content-Type':'application/json','x-goog-api-key':process.env.GEMINI_API_KEY},
    body:JSON.stringify({systemInstruction:{parts:[{text:instruction}]},contents:[{role:'user',parts:[{text:JSON.stringify(attempts)}]}],generationConfig:{maxOutputTokens:650,temperature:0,responseMimeType:'application/json',responseSchema:schema}})
  })
  if (!response.ok) throw Error('Model status '+response.status)
  const answer=(await response.json()).candidates?.[0]?.content?.parts?.find(p=>p.text&&!p.thought)?.text
  if(!answer) throw Error('Empty response')
  return feedback(scene,attempts,JSON.parse(answer))
}

function build(origin, secret, respond=coach) {
  const tickets = new Map()
  const server = http.createServer(async (req,res)=>{
    if(req.url==='/' && req.method==='GET') return res.end('Second Take is online')
    if(req.url!='/voice'||req.method!='POST') return res.writeHead(404).end()
    try {
      let body=''
      for await(const chunk of req){
        body+=chunk
        if(body.length>32768) return res.writeHead(413).end()
      }
      const fields=Object.fromEntries(new URLSearchParams(body))
      if(!fields.CallSid || !twilio.validateRequest(secret,req.headers['x-twilio-signature']||'',origin+'/voice',fields))
        return res.writeHead(403).end()
      const path='/relay/'+randomUUID()
      tickets.set(path,fields.CallSid)
      setTimeout(()=>tickets.delete(path),45000).unref()
      const xml=new twilio.twiml.VoiceResponse()
      xml.connect().conversationRelay({url:origin.replace('https:','wss:')+path,language:'en-US',ttsProvider:'Google',voice:'en-US-Chirp3-HD-Aoede',welcomeGreeting:greeting,interruptible:'speech'})
      xml.hangup()
      res.writeHead(200,{'Content-Type':'text/xml','Cache-Control':'no-store'}).end(xml.toString())
    } catch {res.writeHead(400).end()}
  })
  const wss=new WebSocketServer({noServer:true,maxPayload:32768})
  server.on('upgrade',(req,socket,head)=>{
    const sid=tickets.get(req.url)
    if(!sid||wss.clients.size>=4) return socket.destroy()
    tickets.delete(req.url)
    wss.handleUpgrade(req,socket,head,ws=>{
      let ready=false, attempts=[], pending, turns=0, scene=scenes.deadline, lastLine=greeting
      const timer=setTimeout(()=>ws.close(),180000)
      function cancel(){pending?.abort();pending=null}
      ws.on('close',()=>{clearTimeout(timer);cancel();attempts=[]})
      ws.on('error',()=>ws.terminate())
      function say(token){lastLine=token;if(ws.readyState===1)ws.send(JSON.stringify({type:'text',token,last:true}))}
      ws.on('message',async data=>{
        let msg
        try{msg=JSON.parse(data)}catch{return ws.close()}
        if(!msg||typeof msg!=='object')return ws.close()
        if(!ready){
          if(msg.type!=='setup'||msg.callSid!==sid)return ws.close()
          ready=true
          return
        }
        if(msg.type==='interrupt')return cancel()
        if(msg.type!=='prompt'||!msg.last||typeof msg.voicePrompt!=='string')return
        cancel()
        const input=msg.voicePrompt.trim().slice(0,800)
        if(!input)return say('Could you repeat that?')
        const command=input.toLowerCase().replace(/[.!?]+$/,'').trim()
        if(command==='reset'){attempts=[];return say('Second Take. '+scene.opening)}
        if(command==='example')return say('One possible answer. '+scene.model+' Now try your own words.')
        if(command==='repeat')return say(lastLine)
        if(command==='help')return say('Say example, repeat, reset, switch, or stop. Or say deadline, workload, or booking.')
        if(command==='switch'||Object.hasOwn(scenes,command)){
          const list=Object.values(scenes)
          scene=scenes[command]||list[(list.indexOf(scene)+1)%list.length]
          attempts=[]
          return say(scene.opening)
        }
        if(/^stop[.!?]?$/i.test(input)||++turns>10)return ws.close()
        const job=pending=new AbortController()
        const next=[...attempts,input].slice(-2)
        try{
          const answer=await respond(next,AbortSignal.any([job.signal,AbortSignal.timeout(8000)]),scene)
          if(pending===job){attempts=next;say(answer)}
        }catch{if(pending===job)say('I lost the coaching connection. Please repeat your answer.')}
      })
    })
  })
  return server
}
if(require.main===module){
  const {PUBLIC_ORIGIN,TWILIO_AUTH_TOKEN,GEMINI_API_KEY,PORT}=process.env
  if(!/^https:\/\/[a-z0-9.-]+$/i.test(PUBLIC_ORIGIN)||!TWILIO_AUTH_TOKEN||!GEMINI_API_KEY)throw Error('Configure HTTPS origin and both server secrets')
  build(PUBLIC_ORIGIN,TWILIO_AUTH_TOKEN).listen(Number(PORT||3000))
}
module.exports={build,coach}
