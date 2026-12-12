/**
 * Virtual Hillol portfolio assistant.
 * Live model calls use a secure server-side API; if unavailable,
 * a deterministic preview answers from reviewed public career facts.
 */
(() => {
  "use strict";
  const launcher=document.getElementById("vh-launcher");
  const panel=document.getElementById("vh-panel");
  if(!launcher||!panel)return;
  const closeButton=panel.querySelector("[data-vh-close]");
  const messages=panel.querySelector("#vh-messages");
  const form=panel.querySelector("#vh-form");
  const input=panel.querySelector("#vh-input");
  const send=panel.querySelector("#vh-send");
  const suggestions=panel.querySelector("#vh-suggestions");
  const status=panel.querySelector("#vh-status");
  const reset=panel.querySelector("#vh-reset");
  const active=panel.querySelector("#vh-mode");
  const API_BASE="https://virtual-hillol-api-xi.vercel.app";
  const teaser=document.getElementById("vh-teaser");
  const teaserDismiss=document.getElementById("vh-teaser-dismiss");
  const teaserStart=document.getElementById("vh-teaser-start");
  // The portrait launcher keeps the same circular appearance throughout the page.
  const TEASER_DELAY_MS=8000;
  const TEASER_SESSION_KEY="virtual-hillol-greeting-seen-v3";
  let teaserHandled=false;
  let teaserTimer=null;
  let teaserElapsedVisibleMs=0;
  let teaserStartedAt=0;
  function hasSeenTeaser(){
    if(teaserHandled)return true;
    try{return sessionStorage.getItem(TEASER_SESSION_KEY)==="1";}
    catch(_){return false;}
  }
  function pauseTeaser(){
    if(teaserTimer===null)return;
    clearTimeout(teaserTimer);
    teaserTimer=null;
    teaserElapsedVisibleMs=Math.min(TEASER_DELAY_MS,
      teaserElapsedVisibleMs+Math.max(0,Date.now()-teaserStartedAt));
  }
  function hideTeaser(){
    pauseTeaser();
    if(teaser)teaser.hidden=true;
    teaserHandled=true;
    try{sessionStorage.setItem(TEASER_SESSION_KEY,"1");}catch(_){}
  }
  function scheduleTeaser(){
    if(!teaser||hasSeenTeaser()||opened||teaserTimer!==null||
       document.hidden)return;
    teaserStartedAt=Date.now();
    teaserTimer=setTimeout(()=>{
      teaserTimer=null;
      teaserElapsedVisibleMs=TEASER_DELAY_MS;
      if(opened||hasSeenTeaser()||document.hidden)return;
      // Do not interrupt visitors while an experience or portrait dialog is open.
      if(document.querySelector('dialog[open], [role="dialog"]:not([hidden])')){
        teaserElapsedVisibleMs=TEASER_DELAY_MS-3000;
        scheduleTeaser();
        return;
      }
      teaser.hidden=false;
      teaserHandled=true;
      try{sessionStorage.setItem(TEASER_SESSION_KEY,"1");}catch(_){}
    },Math.max(0,TEASER_DELAY_MS-teaserElapsedVisibleMs));
  }
  // Count time spent actively viewing the page. Returning to a background
  // tab must not silently cancel the one-time invitation.
  document.addEventListener("visibilitychange",()=>{
    if(document.hidden)pauseTeaser();
    else scheduleTeaser();
  });
  let kb=null,opened=false,chatCount=0,lastFocus=null;
  let liveReady=false,conversation=[],checking=false,conversationGeneration=0;
  async function checkAI(){
    if(checking)return;
    checking=true;
    try{
      const response=await fetch(API_BASE+"/api/health",{mode:"cors",cache:"no-store",signal:AbortSignal.timeout(6500)});
      if(!response.ok)throw Error("health_unavailable");
      const data=await response.json();
      liveReady=data.operational===true&&data.mode==="live"&&data.model==="openai/gpt-6-luna";
    }catch(_){liveReady=false;}
    checking=false;
    if(chatCount===0)greeting();
    if(liveReady){
      active.textContent="Online";
      status.textContent="Ready to chat";
    }else{
      active.textContent="Preview";
      status.textContent=kb?"Preview answers":"Loading portfolio…";
    }
  }
  function fitConversation(items){
    // A request always begins and ends with a user message.
    // Retain complete recent user/assistant pairs within the API limits.
    let turns=items.slice(-7);
    while(turns.length>1&&turns[0].role!=="user")turns.shift();
    while(turns.length>1&&turns.reduce((total,msg)=>total+msg.content.length,0)>17000)turns=turns.slice(2);
    return turns;
  }
  const escape=s=>String(s||"").trim();
  const FALLBACK="I can answer questions about my work in business applications and IT service management, the teams I've worked with and my projects. Try asking about a specific company or project.";
  const quick=[
    "How did you work with billing vendors?",
    "What do you do at RWE?",
    "How do you investigate incidents?",
    "What did you test at E.ON?",
    "How does OpsLens measure service levels?"
  ];
  // Render the small subset of Markdown used by the AI, using DOM nodes only.
  // Never inject model-generated HTML into the page.
  function appendInline(parent,line){
    const re=/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+|mailto:[^\s)]+)\)|\*\*([^*\n]+)\*\*|__([^_\n]+)__|`([^`\n]+)`|\*([^*\n]+)\*|_([^_\n]+)_/g;
    let last=0,match;
    while((match=re.exec(line))!==null){
      if(match.index>last)parent.appendChild(document.createTextNode(line.slice(last,match.index)));
      if(match[1]!==undefined){
        const a=document.createElement("a");
        a.textContent=match[1];
        a.href=match[2];
        if(/^https?:\/\//i.test(match[2])){
          a.target="_blank";
          a.rel="noopener noreferrer";
        }
        parent.appendChild(a);
      }else{
        const name=match[3]!==undefined||match[4]!==undefined?"strong":
          match[5]!==undefined?"code":"em";
        const element=document.createElement(name);
        element.textContent=match[3]??match[4]??match[5]??match[6]??match[7];
        parent.appendChild(element);
      }
      last=re.lastIndex;
    }
    if(last<line.length)parent.appendChild(document.createTextNode(line.slice(last)));
  }
  function renderAnswer(bubble,content){
    const lines=String(content).replace(/\r\n?/g,"\n").trim().split("\n");
    let paragraph=[],list=null,code=null;
    function flushParagraph(){
      if(!paragraph.length)return;
      const p=document.createElement("p");
      paragraph.forEach((line,index)=>{
        if(index)p.appendChild(document.createElement("br"));
        appendInline(p,line);
      });
      bubble.appendChild(p);
      paragraph=[];
    }
    function closeList(){list=null;}
    function flushCode(){
      if(code===null)return;
      const pre=document.createElement("pre"),element=document.createElement("code");
      element.textContent=code.join("\n");
      pre.appendChild(element);bubble.appendChild(pre);code=null;
    }
    for(const line of lines){
      const trimmed=line.trim();
      if(/^(`{3,}|~{3,})/.test(trimmed)){
        flushParagraph();closeList();
        if(code===null)code=[];else flushCode();
        continue;
      }
      if(code!==null){code.push(line);continue;}
      if(!trimmed){flushParagraph();closeList();continue;}
      const bullet=line.match(/^\s{0,3}([-+*]|\d+[.)])\s+(.+)$/);
      if(bullet){
        flushParagraph();
        const type=/^\d/.test(bullet[1])?"ol":"ul";
        if(!list||list.tagName.toLowerCase()!==type){
          list=document.createElement(type);
          list.className="vh-md-list";
          bubble.appendChild(list);
        }
        const item=document.createElement("li");
        appendInline(item,bullet[2].trim());
        list.appendChild(item);
        continue;
      }
      closeList();
      const heading=line.match(/^\s{0,3}#{1,4}\s+(.+)$/);
      if(heading){
        flushParagraph();
        const p=document.createElement("p");p.className="vh-md-heading";
        appendInline(p,heading[1].replace(/\s+#+\s*$/,"").trim());
        bubble.appendChild(p);
        continue;
      }
      const quote=line.match(/^\s*>\s?(.+)$/);
      if(quote){
        flushParagraph();
        const p=document.createElement("p");p.className="vh-md-quote";
        appendInline(p,quote[1]);
        bubble.appendChild(p);
        continue;
      }
      paragraph.push(trimmed);
    }
    flushParagraph();flushCode();
  }
  function addMessage(kind,text,opts={}){
    const wrap=document.createElement("div");
    wrap.className="vh-message "+(kind==="user"?"vh-user":"vh-assistant");
    const bubble=document.createElement("div");
    bubble.className="vh-bubble";
    if(kind==="assistant")renderAnswer(bubble,text);
    else {
      // Visitor questions must remain literal, including pasted Markdown/HTML.
      const p=document.createElement("p");
      p.textContent=String(text);
      bubble.appendChild(p);
    }
    if(opts.sources?.length){
      const note=document.createElement("div");note.className="vh-source";
      note.textContent="Based on: "+opts.sources.join(" · ");
      bubble.appendChild(note);
    }
    if(opts.caution){
      const note=document.createElement("p");note.className="vh-caution";
      note.textContent=opts.caution;bubble.appendChild(note);
    }
    wrap.appendChild(bubble);messages.appendChild(wrap);
    messages.scrollTop=messages.scrollHeight;
    return wrap;
  }
  function greeting(){
    conversationGeneration++;
    messages.replaceChildren();chatCount=0;conversation=[];
    addMessage("assistant","Hi, I'm Virtual Hillol. Ask me about a system I've supported, a change I've worked on or one of my projects.");
    renderSuggestions();
  }
  function renderSuggestions(){
    suggestions.replaceChildren();
    if(chatCount>1){suggestions.hidden=true;return;}
    suggestions.hidden=false;
    for(const q of quick){
      const b=document.createElement("button");b.type="button";b.className="vh-chip";b.textContent=q;
      b.addEventListener("click",()=>ask(q));suggestions.appendChild(b);
    }
  }
  function roleAnswer(id){
    const role=kb.experience.find(item=>item.id===id);
    if(!role)return {text:FALLBACK};
    const tasks=role.work.slice(0,5).map(task=>"- "+task).join("\n");
    return {text:role.summary+"\n\n"+tasks,sources:[role.company+" · "+role.title]};
  }
  function skillAnswer(ids){
    const ss=ids.map(id=>kb.skills.find(x=>x.id===id)).filter(Boolean);
    if(!ss.length)return {text:FALLBACK};
    const text=ss.map(x=>x.name+": "+x.topics.slice(0,5).join(", ")+". My relevant experience includes "+x.evidence.join(" and ")+".").join("\n\n");
    return {text,sources:["Experience and expertise"]};
  }
  function overview(){
    return {text:"I have "+kb.identity.yearsCombinedExperience+
      "\n\nAt HRC Technologies, I coordinated billing system changes with users and vendors. At RWE Renewables, I document how IT and OT systems connect and who supports them.",sources:["Professional experience"]};
  }
  // Answer contact and recruitment questions locally even while live chat is online.
  function profileReply(q){
    const hiring=/\b(job (description|offer|match|posting|opening|opportunity)|vacancy|why hire|hire (you|hillol)|hiring|recruit(er|ing)?|notice period|earliest start|stellenangebot|jobsuche)\b/i;
    const availability=/\b(open to|looking for|available for|considering)\b.{0,30}\b(work|hire|jobs?|roles?|positions?|offers?|opportunit(?:y|ies))\b/i;
    if(hiring.test(q)||availability.test(q)||/\b(available to start|fit (this|our|the) (role|job|position)|job fit)\b/i.test(q)){
      return "I'm focused on my current work and I'm not considering new roles.";
    }
    if(/\b(visa|residence permit|work permit|work authori[sz]ation|right to work|immigration|sponsorship|work eligibility|salary|relocation|aufenthaltstitel|arbeitserlaubnis)\b/i.test(q)){
      return "I keep personal and employment details private. I can tell you about my experience or projects.";
    }
    if(/\b(phone|telephone|mobile number|call (?:me|you|hillol)|contact (?:info(?:rmation)?|details|you|hillol)|reach (?:you|hillol)|email|e-mail|whatsapp|telefon(?:nummer)?|handy(?:nummer)?)\b/i.test(q.trim())||/^contact\W*$/i.test(q.trim())){
      return "For questions about my work, you can email me at "+kb.identity.publicContact.email+".";
    }
    return null;
  }
  function getAnswer(q){
    if(/\b(about yourself|introduce yourself|who are you|what do you do(?=\W*$)|your background|experience overall|your strengths)\b/i.test(q))return overview();
    if(/\b(billing|hrc)\b/i.test(q)&&/\b(vendors?|requirements|testing|changes?)\b/i.test(q)){
      return {text:"I was the main contact for two billing system projects at HRC Technologies. I gathered requirements from the billing team, coordinated changes with the vendor and helped users test whether the system was ready for production.",sources:["HRC Technologies"]};
    }
    if(/\b(hrc|billing|telecom|call detail|cdr)\b/i.test(q))return roleAnswer("hrc");
    if(/\b(tk elevator|tke|elevator|iot|predictive maintenance)\b/i.test(q))return roleAnswer("tke");
    if(/\b(rwe|renewable|scada|it\/ot)\b/i.test(q))return roleAnswer("rwe");
    if(/\b(vaillant|aris|bpmn|it4it)\b/i.test(q))return roleAnswer("vaillant");
    if(/\b(e\.?on|intranet|unily|compass)\b/i.test(q))return roleAnswer("eon");
    if(/\b(yes private)\b/i.test(q))return roleAnswer("yes");
    if(/\b(opslens|service desk intelligence)\b/i.test(q))return {text:"I built OpsLens to explore 3,200 synthetic service desk incidents. It measures the two highest priorities in calendar hours. For lower priorities it counts business hours, excluding configured holidays and time on hold.\n\n[Read the OpsLens case study](https://hillol.de/projects/opslens/) or [open the live demo](https://opslens-hjsarkers-projects.vercel.app/).",sources:["Public OpsLens repository and methodology"]};
    if(/\b(germany power pulse|power pulse|smard)\b/i.test(q))return {text:"Germany Power Pulse is an electricity market analytics project using official SMARD observations. The Python pipeline handles hourly data, missing observations and reporting measures. Renewable share is calculated only for fully observed generation hours. The dashboard is descriptive, not a causal or forecasting model.\n\n[See how the pipeline works](https://hillol.de/projects/germany-power-pulse/) or [open the dashboard](https://hjsarker.github.io/germany-power-pulse/).",sources:["Germany Power Pulse source and methodology"]};
    if(/\b(bahnpulse|bahn pulse)\b/i.test(q))return {text:"BahnPulse explores historical German train-stop observations, including delays, cancellations and station patterns. It is an analytical dashboard, not real-time journey tracking or a prediction service.\n\n[Explore BahnPulse](https://bahn-pulse.vercel.app/).",sources:["Public BahnPulse project documentation"]};
    if(/\b(power\s?bi|dashboard|dax|power query|sql|databricks|spark|reporting|analytics)\b/i.test(q))return skillAnswer(["powerbi","sql","data-platform"]);
    if(/\b(microsoft 365|office 365|m365|intune|exchange|active directory|windows|gpo|network|wi.fi|vpn|dns|dhcp|device|printers|infrastructure)\b/i.test(q))return skillAnswer(["infrastructure","it-support"]);
    if(/\b(business applications?|application (?:management|support)|requirements|vendors?|uat|acceptance testing|releases?)\b/i.test(q))return skillAnswer(["applications","migration"]);
    if(/\b(itsm|it service management|incidents?|problem management|service levels?|sla|troubleshoot(?:ing)?|jira)\b/i.test(q)){
      return {text:"At TK Elevator, I investigated reporting incidents by checking the source data in Databricks against the Power BI report. I recorded findings in Jira and verified the fix.\n\nAt HRC, I used Oracle SQL to compare call records with invoices and worked with the vendor when the billing application needed a change.",sources:["TK Elevator","HRC Technologies"]};
    }
    if(/\b(it support|it operations|helpdesk|service desk|tickets?|end user)\b/i.test(q))return skillAnswer(["it-support"]);
    if(/\b(ml|ai|artificial intelligence|genai|llm|saas|hiredraft|project|github|portfolio|built|build)\b/i.test(q)){
      if(/\b(ml|ai|genai|llm|saas|hiredraft)\b/i.test(q))return {text:"My main independent AI application project is HireDraftAI, a SaaS product for CV and cover letter generation. I've directed its product workflows and worked on LLM integrations, prompt design, testing, validation, deployment and maintenance with extensive assistance from Codex and Claude.\n\nThat is applied AI project experience, not years of employment as an AI engineer. I also have projects in 3D visualization, energy data and analytics.",sources:["AI profile update","Portfolio projects"]};
      return {text:"My public portfolio includes OpsLens (synthetic IT service desk analytics), Germany Power Pulse (energy data), Auto Pulse (automotive analytics), BahnPulse (historical railway reliability), HireDraftAI (AI-assisted career documents), Cosmic Atlas (3D visualization) and an interactive AI history timeline.\n\nYou can open these projects on my portfolio and ask me about the technologies behind each.",sources:["Portfolio projects"]};
    }
    if(/\b(education|bachelor|master|degree|university|zab|study|studies)\b/i.test(q))return {text:"I completed my B.Sc. in Computer Science and Engineering at American International University-Bangladesh in 2015. ZAB has assessed it as comparable to a German bachelor's degree.\n\nI'm also studying for an M.Sc. in Data Science at TU Dortmund University. The master's is still ongoing; I haven't completed it yet.",sources:["CV","ZAB comparability noted in profile"]};
    if(/\b(certifi|qualification|rhce|rhsca|red hat|itil|azure exam)\b/i.test(q))return {text:"I hold Red Hat Certified System Administrator (RHCSA), the Google Data Analytics Professional Certificate, and the Wharton/University of Pennsylvania Business Analytics Specialization.\n\nI've also studied ITIL v4 and Microsoft Azure Fundamentals preparation material, but I'm not representing those courses as passed professional certification exams.",sources:["CV","Master profile"]};
    if(/\b(german|english|languages?|bangla|hindi)\b/i.test(q))return {text:"I work in English. Bangla is my native language, I speak Hindi fluently and my German is at an elementary level.",sources:["Languages"]};
    if(/\b(hello|hi|hey|good morning|good evening)\b/i.test(q))return {text:"Hello! Ask me about business applications, IT service management or a project like OpsLens."};
    return {text:FALLBACK};
  }
  async function ask(question){
    // Ignore extra clicks while loading or while an AI response is in flight.
    if(send.disabled||input.disabled)return;
    const generation=conversationGeneration;
    const q=escape(question);
    if(!q)return;
    if(q.length>11500){addMessage("assistant","Please keep your message below 11,500 characters.");return;}
    addMessage("user",q);chatCount++;renderSuggestions();
    input.value="";autoResize();
    const reply=profileReply(q);
    if(reply){
      addMessage("assistant",reply);
      input.focus();
      return;
    }
    if(!liveReady){
      const answer=kb?getAnswer(q):{text:"My portfolio could not be loaded."};
      addMessage("assistant",answer.text,answer);
      input.focus();
      return;
    }
    send.disabled=true;
    input.disabled=true;
    status.textContent="Writing a reply…";
    const requestMessages=fitConversation([...conversation,{role:"user",content:q}]);
    try{
      const response=await fetch(API_BASE+"/api/chat",{
        method:"POST",
        mode:"cors",
        cache:"no-store",
        headers:{"Content-Type":"application/json"},
        body:JSON.stringify({messages:requestMessages}),
        signal:AbortSignal.timeout(28000)
      });
      const data=await response.json().catch(()=>({}));
      if(generation!==conversationGeneration)return;
      if(!response.ok){
        if(data.error==="not_configured"||data.error==="budget_exhausted"){
          liveReady=false;
          active.textContent="Preview";
        }
        throw Error(data.message||(
          response.status===429?"The chat is receiving too many requests. Please try again shortly.":
          "My AI connection is temporarily unavailable. You can try again shortly."));
      }
      if(typeof data.reply!=="string"||!data.reply.trim())throw Error("I couldn't generate a complete reply. Please try again.");
      const answer=data.reply.trim();
      addMessage("assistant",answer);
      conversation=[...requestMessages,{role:"assistant",content:answer}].slice(-8);
    }catch(err){
      if(generation!==conversationGeneration)return;
      addMessage("assistant",String(err.message||"AI connection unavailable.")+
        "\n\nI can still give you an evidence-based preview answer:\n\n"+
        (kb?getAnswer(q).text:"Please contact me directly."));
    }finally{
      send.disabled=false;input.disabled=false;
      status.textContent=liveReady?"Ready to chat":"Preview answers";
      input.focus();
    }
  }
  function autoResize(){input.style.height="auto";input.style.height=Math.min(input.scrollHeight,138)+"px";}
  function open(){
    hideTeaser();
    if(opened)return;lastFocus=document.activeElement;opened=true;
    panel.hidden=false;launcher.setAttribute("aria-expanded","true");
    document.body.classList.add("vh-chat-open");
    checkAI();
    setTimeout(()=>input.focus(),0);
  }
  function close(){
    if(!opened)return;opened=false;panel.hidden=true;
    launcher.setAttribute("aria-expanded","false");
    document.body.classList.remove("vh-chat-open");
    if(lastFocus?.isConnected)lastFocus.focus();
    else launcher.focus();
  }
  if(teaser&&teaserDismiss&&teaserStart){
    teaserDismiss.addEventListener("click",hideTeaser);
    teaserStart.addEventListener("click",open);
    scheduleTeaser();
  }
  launcher.addEventListener("click",()=>opened?close():open());
  document.querySelectorAll("[data-vh-open]").forEach(b=>b.addEventListener("click",open));
  closeButton.addEventListener("click",close);
  document.addEventListener("keydown",e=>{
    if(!opened)return;
    if(e.key==="Escape"){e.preventDefault();close();}
    if(e.key!=="Tab")return;
    const els=Array.from(panel.querySelectorAll("button:not(:disabled),textarea,[href]")).filter(el=>el.getClientRects().length>0);
    if(!els.length)return;
    const first=els[0],last=els[els.length-1];
    if(e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus();}
    else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus();}
  },true);
  form.addEventListener("submit",e=>{e.preventDefault();ask(input.value);});
  input.addEventListener("input",autoResize);
  input.addEventListener("keydown",e=>{if(e.key==="Enter"&&!e.shiftKey){e.preventDefault();form.requestSubmit();}});
  reset.addEventListener("click",()=>{greeting();input.value="";autoResize();input.focus();});
  greeting();send.disabled=true;
  fetch("./data/virtual-hillol-knowledge.json?v=20261212",{cache:"no-cache"}).then(r=>{
    if(!r.ok)throw new Error("Knowledge request "+r.status);return r.json();
  }).then(data=>{
    if(data.schemaVersion!==1||!data.identity?.publicContact?.email||!Array.isArray(data.experience)||data.experience.length!==6||!Array.isArray(data.skills))throw new Error("Knowledge structure");
    kb=data;send.disabled=false;status.textContent="Preview answers";
    active.textContent="Preview";
    input.disabled=false;
    checkAI();
  }).catch(()=>{
    status.textContent="Knowledge temporarily unavailable";
    send.disabled=true;input.disabled=true;
    addMessage("assistant","I couldn't load my portfolio information. You can still use the contact link on this page.");
  });
})();
