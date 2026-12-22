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
