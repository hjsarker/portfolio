"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const chat=require("../api/chat.js");
const health=require("../api/health.js");
const ORIGIN="https://hjsarker.github.io";
function res(){
  return {
    headers:{},code:200,payload:null,
    setHeader(k,v){this.headers[k]=v;return this;},
    status(n){this.code=n;return this;},
    json(v){this.payload=v;return this;},
    end(){return this;}
  };
}
const req=(method,origin,body)=>({method,headers:{origin,"x-forwarded-for":"203.0.113.8"},body});
test("portfolio domains receive health and chat preflight permission",async()=>{
  for(const origin of [ORIGIN,"https://hillol.de","https://www.hillol.de"]){
    const status=res();
    health(req("GET",origin),status);
    assert.equal(status.code,200);
    assert.equal(status.headers["Access-Control-Allow-Origin"],origin);
    const preflight=res();
    await chat(req("OPTIONS",origin),preflight);
    assert.equal(preflight.code,204);
    assert.equal(preflight.headers["Access-Control-Allow-Origin"],origin);
    assert.equal(preflight.headers["Access-Control-Allow-Methods"],"POST, OPTIONS");
  }
});
test("similar-looking and insecure domains remain outside the CORS allowlist",async()=>{
  for(const origin of ["https://hillol.de.evil.example","https://evilhillol.de","http://hillol.de"]){
    const status=res();
    health(req("GET",origin),status);
    assert.equal(status.headers["Access-Control-Allow-Origin"],undefined);
    const preflight=res();
    await chat(req("OPTIONS",origin),preflight);
    assert.equal(preflight.code,403);
    assert.equal(preflight.headers["Access-Control-Allow-Origin"],undefined);
  }
});
test("health is in awaiting_key mode without credential",()=>{
  delete process.env.OPENROUTER_API_KEY;
  const out=res();
  health(req("GET",ORIGIN),out);
  assert.equal(out.code,200);
  assert.equal(out.payload.mode,"awaiting_key");
  assert.equal(out.headers["Access-Control-Allow-Origin"],ORIGIN);
});
test("chat fails closed without a credential",async()=>{
  delete process.env.OPENROUTER_API_KEY;
  const out=res();
  await chat(req("POST",ORIGIN,{messages:[{role:"user",content:"Hi"}]}),out);
  assert.equal(out.code,503);
  assert.equal(out.payload.error,"not_configured");
});
test("only approved origins receive browser CORS permission",async()=>{
  process.env.OPENROUTER_API_KEY="test-key-do-not-use";
  const out=res();
  await chat(req("POST","https://evil.example",{messages:[{role:"user",content:"Hi"}]}),out);
  assert.equal(out.code,403);
  assert.equal(out.headers["Access-Control-Allow-Origin"],undefined);
});
test("incorrect input rejected before contacting AI provider",async()=>{
  process.env.OPENROUTER_API_KEY="test-key-do-not-use";
  const out=res();
  await chat(req("POST",ORIGIN,{messages:[{role:"assistant",content:"hello"}]}),out);
  assert.equal(out.code,400);
  assert.equal(out.payload.error,"invalid_messages");
});
test("the API declines a stale profile before sending anything to the model",async()=>{
  process.env.OPENROUTER_API_KEY="test-key-do-not-use";
  const originalFetch=global.fetch;
  let calls=0;
  global.fetch=async ()=>{
    calls++;
    return {ok:true,text:async()=>JSON.stringify({
      schemaVersion:1,publicOnly:true,experience:Array(6).fill({}),
      identity:{publicContact:{email:"profile@example.com",phone:"private"}}
    })};
  };
  try{
    const out=res();
    await chat(req("POST",ORIGIN,{messages:[{role:"user",content:"Tell me about your projects."}]}),out);
    assert.equal(out.code,503);
    assert.equal(out.payload.error,"knowledge_unavailable");
    assert.equal(calls,1);
  }finally{global.fetch=originalFetch;delete process.env.OPENROUTER_API_KEY;}
});
test("a bounded valid request uses approved public facts and fixed Luna model",async()=>{
  process.env.OPENROUTER_API_KEY="test-key-do-not-use";
  const originalFetch=global.fetch;
  let calls=[];
  global.fetch=async (url,options)=>{
    calls.push({url:String(url),body:options?.body});
    if(new URL(url).pathname.endsWith("virtual-hillol-knowledge.json")){
      return {ok:true,text:async()=>JSON.stringify({
        schemaVersion:1,publicOnly:true,
        experience:Array.from({length:6},(_,i)=>({company:"Test employer "+i})),
        identity:{name:"Hillol",publicContact:{email:"profile@example.com"}}
      })};
    }
    assert.equal(String(url),"https://openrouter.ai/api/v1/chat/completions");
    assert.equal(options.headers.Authorization,"Bearer test-key-do-not-use");
    assert.doesNotThrow(()=>new Headers(options.headers),"Provider headers must use browser-compatible ByteString values");
    const payload=JSON.parse(options.body);
    assert.equal(payload.model,"openai/gpt-6-luna");
    assert.equal(payload.max_tokens,650);
    assert.equal(payload.messages[0].role,"system");
    assert.match(payload.messages[0].content,/business applications and IT service management/i);
    assert.match(payload.messages[0].content,/not considering new roles/);
    assert.doesNotMatch(payload.messages[0].content,/student residence permit/);
    const content=payload.messages.at(-1).content.includes("repeat")?"Call +1 (202) 555-0140.":"I have experience in IT support.";
    return {ok:true,status:200,arrayBuffer:async()=>Buffer.from(JSON.stringify({choices:[{message:{content}}]}))};
  };
  try{
    const out=res();
    await chat(req("POST",ORIGIN,{messages:[{role:"user",content:"Tell me about IT support."}]}),out);
    assert.equal(out.code,200);
    assert.match(out.payload.reply,/I have experience/);
    assert.equal(calls.length,2);
    assert.equal(out.payload.mode,"live");
    assert.ok(!JSON.stringify(out.payload).includes("test-key-do-not-use"));
    const redacted=res();
    await chat(req("POST",ORIGIN,{messages:[{role:"user",content:"Please repeat this number."}]}),redacted);
    assert.equal(redacted.code,200);
    assert.match(redacted.payload.reply,/email link/);
    assert.doesNotMatch(redacted.payload.reply,/[0-9]/);
  }finally{global.fetch=originalFetch;delete process.env.OPENROUTER_API_KEY;}
});

