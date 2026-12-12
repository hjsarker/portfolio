/* Browser smoke tests for the interactive professional experience explorer. */
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const problems=[];
(async()=>{
  const browser=await chromium.launch({headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
  try{
    for(const size of [{name:'desktop',width:1440,height:900},{name:'mobile',width:390,height:844}]){
      const context=await browser.newContext({viewport:{width:size.width,height:size.height},reducedMotion:'reduce'});
      const page=await context.newPage();
      page.on('pageerror',error=>problems.push(size.name+': '+error.message));
      // Browser QA always exercises deterministic preview responses. Never
      // incur real OpenRouter calls just because the production API is live.
      await page.route('https://virtual-hillol-api-xi.vercel.app/api/health',route=>route.fulfill({
        status:200,
        headers:{'access-control-allow-origin':'http://127.0.0.1:8765','content-type':'application/json'},
        body:JSON.stringify({service:'Virtual Hillol API',mode:'awaiting_key',model:'openai/gpt-6-luna',operational:true})
      }));
      await page.goto('http://127.0.0.1:8765/',{waitUntil:'domcontentloaded',timeout:30000});
      await page.locator('.project-card').first().waitFor();
      const heroAction=page.getByRole('link',{name:'See how I built OpsLens'});
      assert.equal(await heroAction.getAttribute('href'),'./projects/opslens/');
      const heroActionBounds=await heroAction.boundingBox();
      assert.ok(heroActionBounds && heroActionBounds.y+heroActionBounds.height<=size.height,
        'The case study button is visible on load');
      const heroPreview=page.locator('.hero-project img');
      await heroPreview.evaluate(image=>image.decode());
      const heroPreviewBounds=await heroPreview.boundingBox();
      assert.ok(heroPreviewBounds && heroPreviewBounds.y<size.height,
        'The real OpsLens screenshot begins in the first viewport');
      for(const role of ['role-rwe','role-tk-elevator','role-hrc']){
        assert.equal(await page.locator('.hero-proof a[href="#'+role+'"]').count(),1);
        assert.equal(await page.locator('#experience #'+role).count(),1);
      }
      await page.screenshot({path:'qa-'+size.name+'-portfolio.png',fullPage:true,timeout:45000});
      // Timed greeting appears on desktop and mobile after eight seconds, without automatically opening the conversation.
      // Fake the timer so browser tests never spend eight seconds waiting.
      const greetingPage=await context.newPage();
      let aiPosts=0;
      greetingPage.on('request',r=>{if(r.url().includes('/api/chat'))aiPosts++;});
      await greetingPage.clock.install();
      await greetingPage.goto('http://127.0.0.1:8765/',{waitUntil:'domcontentloaded'});
      await greetingPage.locator('#vh-launcher').waitFor();
      const invitation=greetingPage.locator('#vh-teaser');
      assert.equal(await invitation.isVisible(),false,'The invitation starts hidden');
      await greetingPage.clock.fastForward(3000);
      assert.equal(await invitation.isVisible(),false,'No early invitation');
      await greetingPage.locator('#work').scrollIntoViewIfNeeded();
      assert.equal(await invitation.isVisible(),false,'Scrolling early does not prematurely reveal the invitation');
      await greetingPage.clock.fastForward(5200);
      assert.equal(await invitation.isVisible(),true,
        'The invitation should appear after eight seconds on '+size.name);
      assert.equal(await greetingPage.locator('#vh-panel').isVisible(),false,
        'The full chat must never open automatically');
      assert.match(await invitation.innerText(),/I built Virtual Hillol/);
      await greetingPage.screenshot({path:'qa-'+size.name+'-chat-invitation.png'});
      // Scrolling into projects must not make a newly displayed invite vanish.
      await greetingPage.locator('#project-grid').scrollIntoViewIfNeeded();
      assert.equal(await invitation.isVisible(),true,
        'The invitation remains visible when browsing projects on '+size.name);
      await greetingPage.locator('#vh-teaser-dismiss').click();
      assert.equal(await invitation.isVisible(),false,'Dismissing the invitation hides it');
      await greetingPage.reload({waitUntil:'domcontentloaded'});
      await greetingPage.clock.fastForward(9000);
      assert.equal(await invitation.isVisible(),false,'Do not repeat the invitation after reload in the same tab');
      assert.equal(aiPosts,0,'The timer must never submit an AI request');
      await greetingPage.close();
      if(size.name==='desktop'){
        // An incognito-like fresh page that stays in a background tab must
        // still show the invitation after eight cumulative visible seconds.
        const bgPage=await context.newPage();
        await bgPage.clock.install();
        await bgPage.goto('http://127.0.0.1:8765/',{waitUntil:'domcontentloaded'});
        await bgPage.locator('#vh-teaser').waitFor({state:'attached'});
        await bgPage.evaluate(()=>{
          window.__teaserTestHidden=false;
          Object.defineProperty(document,'hidden',{
            configurable:true,get:()=>window.__teaserTestHidden
          });
        });
        await bgPage.clock.fastForward(5000);
        await bgPage.evaluate(()=>{
          window.__teaserTestHidden=true;
          document.dispatchEvent(new Event('visibilitychange'));
        });
        await bgPage.clock.fastForward(9000);
        assert.equal(await bgPage.locator('#vh-teaser').isVisible(),false,'Background time must not show the invitation');
        await bgPage.evaluate(()=>{
          window.__teaserTestHidden=false;
          document.dispatchEvent(new Event('visibilitychange'));
        });
        await bgPage.clock.fastForward(3800);
        assert.equal(await bgPage.locator('#vh-teaser').isVisible(),true,'The invitation resumes after returning to the visible tab');
        await bgPage.close();
      }
      {
        const startPage=await context.newPage();
        await startPage.clock.install();
        await startPage.goto('http://127.0.0.1:8765/',{waitUntil:'domcontentloaded'});
        await startPage.clock.fastForward(8500);
        assert.equal(await startPage.locator('#vh-teaser').isVisible(),true,'Show on a fresh tab');
        assert.match(await startPage.locator('#vh-teaser-start').innerText(),/I built Virtual Hillol/);
        await startPage.locator('#vh-teaser-start').click();
        assert.equal(await startPage.locator('#vh-panel').isVisible(),true,'Clicking the speech bubble opens the existing chat');
        assert.equal(await startPage.locator('#vh-teaser').isVisible(),false,'Opening chat hides the bubble');
        await startPage.close();
      }


      // Virtual Hillol: disclosed preview, private source excluded, grounded first-person responses.
      const vh=page.locator('#vh-panel');
      const launch=page.locator('#vh-launcher');
      assert.equal(await vh.isVisible(),false);
      await page.waitForFunction(()=>document.querySelector('#vh-status')?.textContent.includes('Preview answers'),null,{timeout:15000});
      await launch.click();
      await vh.waitFor({state:'visible'});
      assert.equal(await page.locator('.vh-disclosure').count(),0,'Remove the large caution banner');
      assert.match(await page.locator('.vh-head-copy').innerText(),/AI chat about my experience/);
      const headerPhoto=page.locator('.vh-head .vh-brand-photo img');
      assert.equal(await headerPhoto.count(),1,'Chat header displays Hillol portrait instead of H logo');
      assert.equal(await headerPhoto.evaluate(img=>img.complete && img.naturalWidth>0),true,
        'Chat header photo loads successfully');
      assert.equal(await page.locator('.vh-footnote a[href="./privacy.html"]').count(),1,'Privacy details remain accessible');
      assert.match(await page.locator('.vh-message').first().innerText(),/I'm Virtual Hillol/);
      assert.equal(await page.locator('#vh-jd').count(),0);
      assert.doesNotMatch(await vh.innerText(),/job description|visa|work permit|recruiter/i);
      await page.locator('.vh-chip').filter({hasText:'How did you work with billing vendors?'}).click();
      assert.match(await page.locator('.vh-message').last().innerText(),/HRC Technologies/);
      await page.locator('#vh-input').fill('Can you share your phone number?');
      await page.locator('#vh-send').click();
      assert.match(await page.locator('.vh-message').last().innerText(),/hjsarker@gmail\.com/);
      assert.doesNotMatch(await page.locator('.vh-message').last().innerText(),/\d{3}|tel:/);
      await page.locator('#vh-input').fill('What experience do you have with Power BI and SQL?');
      await page.locator('#vh-send').click();
      assert.match(await page.locator('.vh-message').last().innerText(),/TK Elevator|Databricks/);
      await page.locator('#vh-input').fill('What is your visa situation?');
      await page.locator('#vh-send').click();
      assert.match(await page.locator('.vh-message').last().innerText(),/private/);
      for(const question of ['Are you open to work?', 'Can you review a job description?', 'What is your notice period?']){
        await page.locator('#vh-input').fill(question);
        await page.locator('#vh-send').click();
        assert.match(await page.locator('.vh-message').last().innerText(),/not considering new roles/);
      }
      await page.screenshot({path:'qa-'+size.name+'-virtual-hillol.png',timeout:30000});
      // Live mode UI is tested with a safe mock response, not a paid API call.
      const livePage=await context.newPage();
      await livePage.route('https://virtual-hillol-api-xi.vercel.app/api/health',route=>route.fulfill({
        status:200,
        headers:{'access-control-allow-origin':'http://127.0.0.1:8765','content-type':'application/json'},
        body:JSON.stringify({service:'Virtual Hillol API',mode:'live',model:'openai/gpt-6-luna',operational:true})
      }));
      let modelRequests=0;
      await livePage.route('https://virtual-hillol-api-xi.vercel.app/api/chat',async route=>{
        modelRequests++;
        const post=route.request().postDataJSON();
        assert.equal(post.messages.at(-1).role,'user');
        await route.fulfill({
          status:200,
          headers:{'access-control-allow-origin':'http://127.0.0.1:8765','content-type':'application/json'},
          body:JSON.stringify({reply:"I have **9+ years of combined experience** across IT support and BI/data work.\n\n- **Full-time roles:** At HRC Technologies, I supported operations.\n- **Part-time roles:** I worked with **Power BI** and SQL at TK Elevator.\n\n### Technical skills\nI use `SQL` and Power BI.\nSee [my portfolio](https://hjsarker.github.io/portfolio/) for more.\n\n<script>alert(\"not-safe\")</script>",mode:'live',model:'openai/gpt-6-luna'})
        });
      });
      await livePage.goto('http://127.0.0.1:8765/',{waitUntil:'domcontentloaded'});
      await livePage.locator('#vh-launcher').click();
      await livePage.waitForFunction(()=>document.querySelector('#vh-mode')?.textContent==='Online',null,{timeout:10000});
      assert.equal(await livePage.locator('#vh-mode').innerText(),'Online');
      for(const [question,expected] of [
        ['Can I get your phone number?',/hjsarker@gmail\.com/],
        ['Are you available for a new role?',/not considering new roles/]
      ]){
        await livePage.locator('#vh-input').fill(question);
        await livePage.locator('#vh-send').click();
        assert.match(await livePage.locator('.vh-message').last().innerText(),expected);
      }
      assert.equal(modelRequests,0,'Contact and hiring questions are answered locally');
      await livePage.locator('#vh-input').fill('Tell me about your Power BI and SQL skills.');
      await livePage.locator('#vh-send').click();
      await livePage.waitForFunction(()=>document.querySelector('.vh-message:last-child')?.textContent.includes('9+ years of combined experience'),null,{timeout:15000});
      const rendered=livePage.locator('.vh-assistant .vh-bubble').last();
      assert.equal(await rendered.locator('strong').first().innerText(),'9+ years of combined experience','Markdown bold must render as bold');
      assert.equal(await rendered.locator('ul.vh-md-list li').count(),2,'Markdown bullets should be real list items');
      assert.equal(await rendered.locator('.vh-md-heading').innerText(),'Technical skills','Markdown headings should be styled without hashes');
      assert.equal(await rendered.locator('code').first().innerText(),'SQL','Inline code must be formatted');
      assert.equal(await rendered.locator('a[href="https://hjsarker.github.io/portfolio/"]').count(),1,'Safe Markdown links are clickable');
      assert.equal(await rendered.locator('script,iframe,img').count(),0,'Untrusted model HTML must not create DOM nodes');
      assert.match(await rendered.innerText(),/<script>alert/,'Untrusted markup stays readable as text');
      assert.doesNotMatch(await rendered.innerText(),/\*\*|^### /m,'Markdown syntax must not leak into display');
      const formatting=await rendered.locator('ul.vh-md-list').evaluate(el=>({
        list:getComputedStyle(el).listStyleType,
        whitespace:getComputedStyle(el).whiteSpace
      }));
      assert.equal(formatting.list,'disc','Bullets should be visible');
      assert.equal(formatting.whitespace,'normal','Line breaks are controlled by rendered HTML');
      // Pasted user messages stay literal, even if they contain Markdown or HTML.
      await livePage.locator('#vh-input').fill('Can you explain **Power BI** to me?');
      await livePage.locator('#vh-send').click();
      assert.match(await livePage.locator('.vh-user').last().innerText(),/\*\*Power BI\*\*/);
      assert.equal(await livePage.locator('.vh-user').last().locator('strong').count(),0);

      assert.equal(await livePage.locator('.vh-disclosure').count(),0);
      assert.equal(await livePage.locator('#vh-privacy-text').count(),0);
      assert.equal(await livePage.locator('.vh-footnote a[href="./privacy.html"]').count(),1);
      const visibleChat=await livePage.locator('#vh-panel').innerText();
      assert.doesNotMatch(visibleChat,/GPT-6 Luna|OpenRouter|Vercel|I'm an AI representation, not Hillol personally/);
      await livePage.close();
      await page.keyboard.press('Escape');
      assert.equal(await vh.isVisible(),false);
      assert.equal(await launch.getAttribute('aria-expanded'),'false');
      const knowledge=await page.request.get('http://127.0.0.1:8765/data/virtual-hillol-knowledge.json');
      assert.equal(knowledge.status(),200);
      const safeKb=await knowledge.json();
      assert.equal(safeKb.experience.length,6);
      assert.equal(safeKb.projects.length,8);
      assert.ok(safeKb.projects.some(project=>project.name==='BahnPulse'));
      assert.ok(safeKb.projects.some(project=>project.name==='OpsLens'&&project.url==='https://opslens-hjsarkers-projects.vercel.app/'));
      assert.equal(safeKb.identity.publicContact.email,'hjsarker@gmail.com');
      assert.ok(!('phone' in safeKb.identity.publicContact));
      assert.ok(!('visa' in safeKb || 'workingPreference' in safeKb.identity || 'availability' in safeKb.identity));
      assert.doesNotMatch(JSON.stringify(safeKb),/streetAddress|dateOfBirth|certificateId|\+\d{2}[\d ()-]{8,}/i);
      assert.equal(await page.locator('a[href^="tel:"],.availability').count(),0);
      assert.doesNotMatch(await page.locator('body').textContent(),/open to full-time|interested in full-time|paste a job description/i);
      assert.match(await page.title(),/Business Applications & IT Service Management/);

      const visual=await page.evaluate(()=>{
        const card=document.querySelector('.project-card');
        const heading=document.querySelector('#work-heading');
        const link=document.querySelector('link[href*="design.css"]');
        return {
          width:document.documentElement.clientWidth,
          scrollWidth:document.documentElement.scrollWidth,
          cards:document.querySelectorAll('.project-card').length,
          radius:getComputedStyle(card).borderRadius,
          headingWeight:getComputedStyle(heading).fontWeight,
          stylesheet:link?.getAttribute('href')
        };
      });
      // The short section introductions should remain compact at either width.
      const sectionGeometry=await page.evaluate(()=>{
        const collect=(selector,headingSelector,paragraphSelector)=>{
          const section=document.querySelector(selector);
          const heading=section.querySelector(headingSelector);
          const copy=section.querySelector(paragraphSelector);
          const hr=heading.getBoundingClientRect();
          const cr=copy.getBoundingClientRect();
          return {
            paddingTop:parseFloat(getComputedStyle(section).paddingTop),
            headingHeight:hr.height,
            headingRight:hr.right,
            headingBottom:hr.bottom,
            copyLeft:cr.left,
            copyTop:cr.top
          };
        };
        return {
          about:collect('#about','#about-heading','.about-copy .lead'),
          education:collect('.credentials','#credentials-heading','.credential-copy')
        };
      });
      for(const [name,geometry] of Object.entries(sectionGeometry)){
        assert.ok(geometry.paddingTop<=81,name+' has oversized top padding');
        assert.ok(geometry.headingHeight<180,name+' has an oversized introduction heading');
        if(size.name==='desktop' && name!=='education'){
          assert.ok(geometry.copyLeft>=geometry.headingRight-10,name+' content should sit beside the heading');
        }else{
          assert.ok(geometry.copyTop>=geometry.headingBottom-10,name+' supporting copy should follow its heading');
        }
      }
      const mainSections=await page.locator('main > section').evaluateAll(items=>items.map(el=>el.id||el.classList[0]));
      assert.deepEqual(mainSections.slice(0,7),['hero','work','experience','expertise','about','credentials','contact'],
        'The gallery leads straight to experience and the remaining sections');
      assert.equal(await page.locator('#case-studies').evaluate(el=>el.closest('section')?.id),'work',
        'Previously shared case-study links go to the gallery');
      const headings=page.locator('#work-heading,#experience-heading,#expertise-heading,#about-heading,#credentials-heading');
      assert.deepEqual(await headings.allTextContents(),[
        'Selected projects','Professional experience','Expertise','About','Education & certifications'
      ]);
      assert.ok(await headings.evaluateAll(items=>items.every(heading=>{
        const style=getComputedStyle(heading);
        const expected=heading.id==='experience-heading'?'rgb(245, 245, 247)':'rgb(29, 29, 31)';
        return style.color===expected && style.backgroundImage==='none' && !heading.querySelector('em');
      })),'Headings have solid colors for their surfaces');
      assert.equal(await page.locator('#experience').evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(20, 21, 25)');
      assert.equal(await page.locator('#experience .timeline').evaluate(el=>getComputedStyle(el,'::after').content),'none',
        'Reduced motion preserves the static timeline without a moving marker');
      await page.locator('#project-grid').scrollIntoViewIfNeeded();
      const portraitLauncher=page.locator('#vh-launcher');
      assert.equal(await portraitLauncher.locator('.vh-portrait-avatar img').count(),1,'The launcher uses the portfolio portrait');
      assert.equal(await portraitLauncher.locator('.vh-portrait-avatar img').evaluate(img=>img.complete && img.naturalWidth>0),true,
        'The portrait image must load');
      const launcherSize=await portraitLauncher.evaluate(el=>({
        width:Math.round(el.getBoundingClientRect().width),
        height:Math.round(el.getBoundingClientRect().height)
      }));
      const expectedSize=size.name==='desktop'?76:66;
      assert.deepEqual(launcherSize,{width:expectedSize,height:expectedSize},
        'The portrait remains circular while browsing projects');
      assert.equal(await portraitLauncher.locator('.vh-portrait-avatar').evaluate(el=>getComputedStyle(el).borderTopWidth),'0px',
        'Floating portrait has no white border ring');
      assert.equal(await page.locator('.vh-head .vh-brand-photo').evaluate(el=>getComputedStyle(el).borderTopWidth),'0px',
        'Chat header portrait has no white border ring');

      assert.equal(await page.locator('#project-grid .project-link-case').count(),3,'One case study per featured project');
      assert.equal(await page.locator('#work .project-disclaimer,#work .real-preview-chip').count(),0);
      assert.ok(await page.locator('#project-grid .project-card:visible .project-links').evaluateAll(rows=>rows.every(row=>{
        const actions=[...row.querySelectorAll('a')].map(link=>link.getBoundingClientRect());
        return actions.every(action=>action.top===actions[0].top && action.height>=44);
      })),'Gallery actions fit one row with 44px touch targets');
      assert.equal(await page.locator('#expertise a').count(),0,'Expertise is a scan of skills and tools');
      if(size.name==='mobile') {
        assert.equal(await page.locator('.filters').evaluate(el=>getComputedStyle(el).display),'grid','Filters wrap in two-column mobile grid');
      }
      for(const [path,heading] of [
        ['projects/opslens/','OpsLens'],
        ['projects/germany-power-pulse/','Germany'],
        ['projects/hiredraftai/','HireDraftAI']
      ]){
        const visit=await context.newPage();
        const response=await visit.goto('http://127.0.0.1:8765/'+path,{waitUntil:'domcontentloaded'});
        assert.equal(response.status(),200,'Case study returns HTTP 200');
        assert.match(await visit.locator('h1').innerText(),new RegExp(heading));
        assert.equal(await visit.locator('a[href="../../#work"]').count()>=1,true);
        await visit.close();
      }
      for(const asset of ['opslens.png','opslens-hero.webp','power-pulse.jpg','auto-pulse.jpg','hiredraftai.jpg','bahnpulse.jpg','cosmic-atlas.jpg','ai-history.jpg']){
        const response=await page.request.get('http://127.0.0.1:8765/assets/previews/'+asset);
        assert.equal(response.status(),200,'Preview asset exists: '+asset);
      }
      for(const [cover, fallbackSelectors] of [
        ['.project-cover--opslens',['.opslens-preview']],
        ['.project-cover--power',['.real-placeholder','.cover-power-bars']]
      ]){
        const preview=page.locator(cover);
        await preview.scrollIntoViewIfNeeded();
        await page.locator(cover+'.shot-loaded').waitFor();
        for(const selector of fallbackSelectors){
          const fallback=preview.locator(selector);
          assert.equal(await fallback.count(),1,'Cover illustration exists for '+cover);
          assert.equal(await fallback.isHidden(),true,'Cover illustration clears after the screenshot loads');
        }
      }
      assert.equal(visual.cards,7,'Keep all seven project cards in the DOM');
      assert.equal(await page.locator('.project-card:visible').count(),3,'Initially show three featured projects');
      const showMore=page.locator('#projects-show-more');
      assert.equal(await showMore.isVisible(),true,'Show more button is visible');
      assert.equal(await showMore.getAttribute('aria-expanded'),'false');
      assert.match(await showMore.innerText(),/Show 4 more projects/);
      await showMore.click();
      assert.equal(await page.locator('.project-card:visible').count(),7,'Expand to seven projects');
      assert.equal(await showMore.getAttribute('aria-expanded'),'true');
      assert.match(await showMore.innerText(),/Show fewer projects/);
      await showMore.click();
      assert.equal(await page.locator('.project-card:visible').count(),3,'Collapse to three featured projects');
      assert.equal(await showMore.getAttribute('aria-expanded'),'false');
      assert.equal(await page.locator('.filter[data-filter="all"] span').innerText(),'07');
      assert.equal(await page.locator('#p-opslens').count(),1);
      assert.equal(await page.locator('#p-opslens').locator('..').locator('a[href="https://opslens.hillol.de/"]').count(),1);
      assert.equal(await page.locator('#p-opslens').locator('..').locator('a[href="https://github.com/hjsarker/opslens"]').count(),1,'Published OpsLens code repository link');
      assert.equal(await page.locator('[aria-labelledby="p-power"] a[href="https://power-pulse.hillol.de/"]').count(),1);
      assert.equal(await page.locator('[aria-labelledby="p-hiredraft"] a[href="https://hiredraftai.hillol.de/"]').count(),1);

      assert.deepEqual(await page.locator('.project-grid .project-card h3').allTextContents(),[
        'OpsLens','Germany Power Pulse','HireDraftAI','Auto Pulse','BahnPulse','Cosmic Atlas','AI: The Long Road to Now'
      ],'Featured project order');
      assert.equal(await page.locator('.project-collaboration h3').innerText(),'Collective AI Tools');
      assert.equal(await page.locator('.filter[data-filter="collab"]').count(),0,'Collaboration moved out of the featured grid');
      assert.match(await page.locator('#hero-title').innerText(),/Business applications\s+& IT service management\./);
      await page.locator('.filter[data-filter="data"]').click();
      assert.equal(await page.locator('.project-card:visible').count(),4,'Data filter includes BahnPulse and OpsLens');
      assert.equal(await showMore.isVisible(),false,'Category filters show every match immediately');
      await page.locator('.filter[data-filter="all"]').click();
      assert.equal(await page.locator('.project-card:visible').count(),3,'All filter restores the featured projects');
      assert.equal(await showMore.isVisible(),true);
      assert.ok(visual.scrollWidth<=visual.width+8,'No unwanted horizontal overflow: '+JSON.stringify(visual));
      assert.match(visual.stylesheet,/^\.\/design\.css\?v=\d{8}-[a-z0-9-]+$/,'Versioned portfolio CSS URL');
      // New portrait must be accessible without breaking the name's back-to-top link.
      assert.equal(await page.locator('.brand-name-link[href="#top"]').count(),1,'Name still links to top');
      const portraitIcon=page.locator('#brand-photo-toggle img');
      assert.match(await portraitIcon.getAttribute('src'),/assets\/portrait\.webp/);
      await page.waitForFunction(()=>document.querySelector('#brand-photo-toggle img')?.naturalWidth>0);
      await page.locator('#brand-photo-toggle').click();
      const portraitDialog=page.locator('#portrait-dialog');
      assert.equal(await portraitDialog.isVisible(),true,'Clicking the portrait opens a larger view');
      assert.equal(await portraitDialog.locator('img').isVisible(),true);
      await page.keyboard.press('Escape');
      assert.equal(await portraitDialog.isVisible(),false,'Escape closes the enlarged portrait');
      await page.locator('#brand-photo-toggle').click();
      await page.locator('#portrait-dialog-close').click();
      assert.equal(await portraitDialog.isVisible(),false,'Close button dismisses portrait');
      const headerLinks=page.locator('.header-quicklinks a');
      assert.equal(await headerLinks.count(),4,'Four professional and contact links in header');
      const expectedHeaderLinks=[
        'https://www.linkedin.com/in/hjsarker/',
        'https://github.com/hjsarker',
        'https://hiredraftai.com/',
        'mailto:hjsarker@gmail.com?subject=Portfolio%20enquiry'
      ];
      assert.deepEqual(await headerLinks.evaluateAll(items=>items.map(link=>link.getAttribute('href'))),expectedHeaderLinks);
      const pngs=page.locator('.header-quicklinks img');
      assert.equal(await pngs.count(),4,'Four self-hosted PNG icons');
      await page.waitForFunction(()=>[...document.querySelectorAll('.header-quicklinks img')].every(img=>img.complete&&img.naturalWidth>0));
      if(size.name==='desktop'){
        assert.equal(await page.locator('.header-quicklinks').isVisible(),true,'Icon dock visible on desktop');
      }else{
        assert.equal(await page.locator('.header-quicklinks').isVisible(),false,'Small mobile header remains uncluttered');
        const menuButton=page.locator('#mobile-toggle');
        await menuButton.click();
        assert.equal(await page.locator('.mobile-quicklinks').isVisible(),true,'Mobile menu contains contact icons');
        assert.equal(await page.locator('.mobile-quicklinks a:visible').count(),4);
        await menuButton.click();
        assert.equal(await page.locator('#mobile-nav').isVisible(),false);
      }
      assert.ok(parseFloat(visual.radius)>=18,'Refined card corner radius applied');
      console.log('VISUAL '+size.name+': '+JSON.stringify(visual));
      await page.locator('[data-exp-company="hrc"]').first().waitFor();
      assert.equal(await page.locator('.exp-timeline-open').count(),1,'Only HRC should have Explore my work');
      assert.equal(await page.locator('.timeline > li').count(),6,'Keep all six employment entries');
      for(const id of ['hrc']){
        assert.equal(await page.locator('.exp-timeline-open[data-exp-company="'+id+'"]').count(),1);
      }
      for(const id of ['rwe','tke','vaillant','eon','yes']){
        assert.equal(await page.locator('.exp-timeline-open[data-exp-company="'+id+'"]').count(),0);
      }
      assert.equal(await page.locator('#experience-explorer').isVisible(),false);
      assert.equal(await page.locator('.exp-feature-invite').count(),0,'Promotional experience panel was removed');
      await page.locator('#role-hrc .exp-timeline-open[data-exp-company="hrc"]').click();
      const modal=page.locator('#experience-explorer');
      await modal.waitFor({state:'visible'});
      assert.match(await page.locator('#exp-modal-title').innerText(),/HRC Technologies/);
      assert.equal(await page.locator('.exp-arch-node').count(),6);
      assert.match(await page.locator('#exp-node-details').innerText(),/Application support/);
      assert.match(await page.locator('.exp-disclosure').innerText(),/sanitized/);
      await page.locator('[data-exp-node="solaris"]').click();
      assert.match(await page.locator('#exp-node-details').innerText(),/not Solaris administration/);
      await page.screenshot({path:'qa-'+size.name+'-architecture.png'});
      await page.locator('[data-exp-tab="workplace"]').click();
      assert.equal(await page.locator('.exp-workplace-tile').count(),7,'Seven distinct workplace IT support areas');
      assert.match(await page.locator('#exp-workplace-detail').innerText(),/onboarding|offboarding/i);
      await page.locator('[data-exp-area="network"]').click();
      assert.match(await page.locator('#exp-workplace-detail').innerText(),/LAN & Wi-Fi/);
      assert.match(await page.locator('#exp-workplace-detail').innerText(),/network administration/);
      await page.locator('[data-exp-area="inventory"]').click();
      assert.match(await page.locator('#exp-workplace-detail').innerText(),/equipment/);
      await page.locator('[data-exp-area="printers"]').click();
      assert.match(await page.locator('#exp-workplace-detail').innerText(),/printers/i);
      await page.locator('[data-exp-area="meetings"]').click();
      assert.match(await page.locator('#exp-workplace-detail').innerText(),/meeting room/i);
      await page.screenshot({path:'qa-'+size.name+'-workplace.png'});
      await page.locator('[data-exp-tab="role"]').click();
      assert.match(await page.locator('.exp-role-grid').innerText(),/DBA/);
      assert.match(await page.locator('.exp-role-grid').innerText(),/Tomcat/);
      assert.match(await page.locator('.exp-role-grid').innerText(),/offboarding/);
      assert.match(await page.locator('.exp-role-grid').innerText(),/Wi-Fi/);
      await page.locator('[data-exp-tab="case"]').click();
      assert.equal(await page.locator('.exp-incident-step').count(),4);
      await page.locator('[data-exp-step="2"]').click();
      assert.match(await page.locator('#exp-incident-panel').innerText(),/DBA/);
      await page.locator('[data-exp-incident="connectivity"]').click();
      assert.equal(await page.locator('[data-exp-incident="connectivity"]').getAttribute('aria-pressed'),'true');
      assert.match(await page.locator('#exp-incident-panel').innerText(),/office network|Wi-Fi/);
      await page.locator('[data-exp-step="2"]').click();
      assert.match(await page.locator('#exp-incident-panel').innerText(),/network specialist/);
      await page.keyboard.press('Escape');
      assert.equal(await modal.isVisible(),false);
      assert.equal(await page.locator('body').evaluate(el=>el.classList.contains('experience-modal-open')),false);
      await page.emulateMedia({reducedMotion:'no-preference'});
      const timeline=page.locator('#experience .timeline');
      const trackLength=await timeline.evaluate(el=>el.lastElementChild.offsetTop);
      const scrollToPosition=offset=>timeline.evaluate((el,value)=>{
        window.scrollTo({top:window.scrollY+el.getBoundingClientRect().top-window.innerHeight*.36+value,behavior:'instant'});
      },offset);
      await scrollToPosition(-20);
      await page.waitForFunction(()=>parseFloat(document.querySelector('.timeline').style.getPropertyValue('--timeline-offset'))===0);
      await scrollToPosition(trackLength/2);
      await page.waitForFunction(length=>{
        const offset=parseFloat(document.querySelector('.timeline').style.getPropertyValue('--timeline-offset'));
        return Math.abs(offset-length/2)<2;
      },trackLength);
      assert.equal(await timeline.evaluate(el=>getComputedStyle(el,'::after').content),'""','Motion marker is visible');
      await scrollToPosition(trackLength+20);
      await page.waitForFunction(length=>parseFloat(document.querySelector('.timeline').style.getPropertyValue('--timeline-offset'))===length,trackLength);
      await scrollToPosition(-20);
      await page.waitForFunction(()=>parseFloat(document.querySelector('.timeline').style.getPropertyValue('--timeline-offset'))===0);
      console.log('PASSED '+size.name+': seven selected projects, eight KB projects, six timeline jobs, HRC-only interactive walkthrough and scroll marker');
      await context.close();
    }
    // Screen-width coverage outside the detailed desktop/390px interaction scenarios.
    for(const width of [320,360,430,768,901,1180]){
      const probe=await browser.newPage({viewport:{width,height:width===320?568:840},reducedMotion:'reduce'});
      try{
        for(const path of ['','projects/opslens/','projects/germany-power-pulse/','projects/hiredraftai/']){
          await probe.goto('http://127.0.0.1:8765/'+path,{waitUntil:'domcontentloaded'});
          const metrics=await probe.evaluate(()=>({
            width:document.documentElement.clientWidth,
            scrollWidth:document.documentElement.scrollWidth
          }));
          assert.ok(metrics.scrollWidth <= metrics.width+8,
            'Horizontal overflow at '+width+'px on '+path+': '+JSON.stringify(metrics));
          if(path && width<=430){
            const name=await probe.locator('.page-header .brand').boundingBox();
            const nav=await probe.locator('.page-header .header-links').boundingBox();
            assert.ok(name && nav && nav.y>=name.y+name.height,'Small screens keep case study navigation below the name');
          }
          if(width===901 && !path){
            const actions=probe.locator('[aria-labelledby="p-power"] .project-links a');
            const rows=await actions.evaluateAll(links=>new Set(links.map(el=>el.getBoundingClientRect().top)).size);
            assert.equal(rows,1,'Germany Power Pulse actions fit when the third column appears');
          }
          if(width===320 && !path){
            const action=await probe.getByRole('link',{name:'See how I built OpsLens'}).boundingBox();
            const screenshot=await probe.locator('.hero-project img').boundingBox();
            assert.ok(action && action.y+action.height<=568,'The primary action fits on a short phone');
            assert.ok(screenshot && screenshot.y<568,'The screenshot starts in the first short-phone viewport');
          }
        }
      }finally{await probe.close();}
    }
    assert.deepEqual(problems,[]);
  }finally{await browser.close();}
})().catch(error=>{console.error('Browser QA failed',problems,error);process.exitCode=1;});
