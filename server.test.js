const test=require('node:test'),assert=require('node:assert/strict')
const {once}=require('node:events')
const {build}=require('./server')
const twilio=require('twilio'),WS=require('ws')
test('signed webhook, relay authentication, coaching, revision and reset',async t=>{
  const origin='https://example.org', secret='dummy', data={CallSid:'CA123'}
  const s=build(origin,secret,async a=>a.join('|')).listen(0,'127.0.0.1')
  await once(s,'listening')
  t.after(()=>s.close())
  const host='127.0.0.1:'+s.address().port
  const request=sig=>fetch('http://'+host+'/voice',{method:'POST',headers:{'X-Twilio-Signature':sig},body:new URLSearchParams(data)})
  assert.equal((await request('wrong')).status,403)
  const xml=await (await request(twilio.getExpectedTwilioSignature(secret,origin+'/voice',data))).text()
  assert.match(xml,/ttsProvider="Google"/)
  assert.match(xml,/voice="en-US-Chirp3-HD-Aoede"/)
  const path=xml.match(/\/relay\/[a-f0-9-]+/)[0]
  const ws=new WS('ws://'+host+path)
  t.after(()=>ws.terminate())
  await once(ws,'open')
  ws.send(JSON.stringify({type:'setup',callSid:data.CallSid}))
  async function turn(voicePrompt){
    ws.send(JSON.stringify({type:'prompt',voicePrompt,last:true}))
    return JSON.parse((await once(ws,'message',{signal:AbortSignal.timeout(2000)}))[0]).token
  }
  assert.equal(await turn('No'),'No')
  assert.equal(await turn('Summary at five'),'No|Summary at five')
  assert.match(await turn('Reset.'),/Second Take/)
  assert.equal(await turn('Hello'),'Hello')
})

const {feedback,scenes}=require('./rehearsal')
const empty={boundary:'',alternative:'',check:'',overcommit:''}
test('fabricated evidence and commitments never become spoken advice',()=>{
  const result=feedback(scenes.deadline,['No'],[{...empty,alternative:'I will deliver tomorrow at noon'}])
  assert.doesNotMatch(result,/tomorrow|noon|all three/)
})
test('an exact promise outside the brief takes priority',()=>{
  const result=feedback(scenes.workload,['I can do both today.'],[{...empty,overcommit:'i can do both today'}])
  assert.match(result,/outside the brief/)
})
test('a booking can be protected without an explicit refusal',()=>{
  const result=feedback(scenes.booking,['Please keep my original booking. Could you check other dates?'],[{...empty,alternative:'check other dates',check:'Could you'}])
  assert.match(result,/all three/)
})
test('malformed model output fails closed',()=>{
  assert.throws(()=>feedback(scenes.deadline,['test'],[{}]),/Incomplete/)
})
test('interruption cancels work, errors allow retry, scene changes clear history',async t=>{
  const origin='https://example.org', secret='dummy', data={CallSid:'CA234'}
  let cancelled=false
  const server=build(origin,secret,async(a,signal,scene)=>{
    if(a.at(-1)==='slow')return new Promise(resolve=>signal.addEventListener('abort',()=>{cancelled=true;resolve('stale')}))
    if(a.at(-1)==='fail')throw Error('model unavailable')
    return a.join('|')
  }).listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(()=>server.close())
  const host='127.0.0.1:'+server.address().port
  const res=await fetch('http://'+host+'/voice',{method:'POST',headers:{'X-Twilio-Signature':twilio.getExpectedTwilioSignature(secret,origin+'/voice',data)},body:new URLSearchParams(data)})
  const ws=new WS('ws://'+host+(await res.text()).match(/\/relay\/[a-f0-9-]+/)[0])
  t.after(()=>ws.terminate())
  await once(ws,'open')
  const send=m=>ws.send(JSON.stringify(m))
  send({type:'setup',callSid:data.CallSid})
  const ask=voicePrompt=>send({type:'prompt',voicePrompt,last:true})
  async function turn(s){
    ask(s)
    return JSON.parse((await once(ws,'message',{signal:AbortSignal.timeout(2000)}))[0]).token
  }
  ask('slow')
  send({type:'interrupt'})
  assert.equal(await turn('fresh'),'fresh')
  assert.ok(cancelled)
  assert.match(await turn('fail'),/repeat/)
  assert.equal(await turn('retry'),'fresh|retry')
  assert.match(await turn('switch'),/manager/)
  assert.match(await turn('example'),/budget/)
  assert.equal(await turn('new'),'new')
  assert.match(await turn('booking'),/receptionist/)
  assert.match(await turn('repeat'),/receptionist/)
  ask('stop')
  await once(ws,'close',{signal:AbortSignal.timeout(2000)})
})
