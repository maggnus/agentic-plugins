#!/usr/bin/env node
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,writeFileSync,rmSync,existsSync,readdirSync,mkdirSync,symlinkSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {curriculum,splitText,capabilities,requireReady,validatePlan,skillRoot,PAGE_BYTES,searchCatalog,libraryResource,parseCraftRequires} from '../skills/craft-design/scripts/craft-guide.mjs';
import {verify} from '../skills/craft-design/scripts/verify.mjs';
import {issueInvocation,consumeInvocation} from '../skills/craft-design/scripts/guide-runtime.mjs';
import {words} from '../hooks/guard.mjs';

assert.deepEqual([...new Set(capabilities.flatMap(c=>c.commands))].sort(),readdirSync(join(skillRoot,'scripts')).filter(p=>p.endsWith('.mjs')).sort(),'every script has a capability-map home');
const baseCurriculum=curriculum();
assert.equal(baseCurriculum.pages.length,2,'base curriculum packs verbatim references into 2 base packets');
assert.ok(baseCurriculum.pages.every(p=>Buffer.byteLength(p.body)<=PAGE_BYTES),'every base packet is <= PAGE_BYTES');
const baseJoined=baseCurriculum.pages.map(p=>p.body.replace(/^=== [^\n]+ ===\n/gm,'')).join('');
for(const ref of ['references/charter.md','references/charter-craft.md','references/visual-concepts.md']){
 assert.ok(baseJoined.includes(readFileSync(join(skillRoot,ref),'utf8')),`${ref} included 100% verbatim in base packets`);
}
assert.deepEqual([...new Set(['charter.md','charter-craft.md','visual-concepts.md',...capabilities.flatMap(c=>c.details).map(p=>p.slice('references/'.length))])].sort(),readdirSync(join(skillRoot,'references')).filter(p=>p.endsWith('.md')).sort(),'every reference is introduced before route selection');

const dir=mkdtempSync(join(tmpdir(),'craft-guide-test-'));
const script=join(skillRoot,'scripts/craft-guide.mjs');
const otherCwd=join(dir,'nested');mkdirSync(otherCwd);
const proofData=join(dir,'proofs');
const absoluteArgs=['begin','--state',join(otherCwd,'state.json')];
issueInvocation(skillRoot,dir,absoluteArgs,proofData);
assert.doesNotThrow(()=>consumeInvocation(skillRoot,otherCwd,absoluteArgs,proofData),'absolute state works when the host reports session cwd and execution uses a different workdir');
assert.throws(()=>consumeInvocation(skillRoot,otherCwd,absoluteArgs,proofData),/did not observe/,'proof is still single-use');
issueInvocation(skillRoot,dir,['begin','--state','state.json'],proofData);
assert.throws(()=>consumeInvocation(skillRoot,otherCwd,['begin','--state','state.json'],proofData),error=>error.message.includes(join(otherCwd,'state.json')),'relative state in another cwd cannot consume the wrong proof; retry prints the actual absolute path');
issueInvocation(skillRoot,dir,absoluteArgs,proofData);
assert.throws(()=>consumeInvocation(skillRoot,otherCwd,['status',...absoluteArgs.slice(1)],proofData),/did not observe/,'command arguments remain bound');
const planArgs=['decide','--state',absoluteArgs[2],'--plan',join(otherCwd,'plan.json')];
issueInvocation(skillRoot,dir,planArgs,proofData);
assert.doesNotThrow(()=>consumeInvocation(skillRoot,otherCwd,planArgs,proofData),'absolute plan path is independent of session cwd');
issueInvocation(skillRoot,dir,['decide','--state',absoluteArgs[2],'--plan','plan.json'],proofData);
assert.throws(()=>consumeInvocation(skillRoot,otherCwd,['decide','--state',absoluteArgs[2],'--plan','plan.json'],proofData),/did not observe/,'relative plan remains cwd-sensitive');

const run=(...args)=>{issueInvocation(skillRoot,process.cwd(),args);return spawnSync(process.execPath,[script,...args],{encoding:'utf8'});};
const finishPackets=(statePath,firstOut)=>{
 let out=firstOut;
 while(true){
  const m=out.match(/Receipt: ([0-9a-f-]+)/);
  if(!m)break;
  const nr=run('next','--state',statePath,'--receipt',m[1]);
  assert.equal(nr.status,0,nr.stderr);
  out=nr.stdout;
 }
 return out;
};
const state=join(dir,'state.json');
const text='Пример 🧭\n\n'.repeat(1500)+'x'.repeat(PAGE_BYTES + 800);
const chunks=splitText(text);
assert.equal(chunks.join(''),text); assert.ok(chunks.every(x=>Buffer.byteLength(x)<=PAGE_BYTES));
const unobserved=spawnSync(process.execPath,[script,'begin','--state',join(dir,'unguarded.json')],{encoding:'utf8'});
assert.equal(unobserved.status,2,'unobserved CLI cannot claim delivery');
assert.match(unobserved.stderr,/unsupported command form OR an inactive hook/);
assert.ok(unobserved.stderr.includes(script));
assert.match(unobserved.stderr,/Retry once.*SAME working directory/);
assert.match(unobserved.stderr,/--no-guard/,'guide-runtime error mentions portable --no-guard mode');
let r=run('begin','--state',state,'--query','saas landing');assert.equal(r.status,0,r.stderr);
assert.match(r.stdout,/Browser: (?:detected|unavailable)/,'begin reports browser availability');
assert.equal(run('begin','--state',state).status,2,'never overwrite an existing task');
assert.throws(()=>requireReady(state),/incomplete/);
assert.equal(run('status','--state',state).status,0);
assert.equal(run('next','--state',state,'--receipt','wrong').status,2,'wrong receipt rejected');
const baseDone=finishPackets(state,r.stdout);
assert.match(baseDone,/BASE COMPLETE/,'next loop reaches BASE COMPLETE');
assert.match(baseDone,/saas-landing/,'begin --query surfaces catalog matches at BASE COMPLETE');
assert.equal(JSON.parse(readFileSync(state)).phase,'choose','completed base packets land in choose');
assert.ok(baseDone.includes(script+' read --path skills/ID/'),'selection names the absolute library reader');

const quickState=join(dir,'quick-state.json');
r=run('begin','--state',quickState);assert.equal(r.status,0,r.stderr);
finishPackets(quickState,r.stdout);
const vc={source:'library-system',systemId:'stripe',adaptation:'Adapted crisp surfaces and palette for this test fixture'};
const quickPlan={visualPath:'direct',reason:'Fast route test',tools:{generation:{status:'unavailable',evidence:'none'},viewing:{status:'available',evidence:'shot.mjs'}},visualContract:vc,entryId:'saas-landing',use:['library','tokens','inspection','preview']};
r=run('decide','--state',quickState,'--json',JSON.stringify(quickPlan));
assert.equal(r.status,0,r.stderr);
const quickDone=finishPackets(quickState,r.stdout);
assert.match(quickDone,/READY\./,'decide + details reach READY');
assert.match(quickDone,/library\/skills\/saas-landing\/ENTRY\.md/,'compact use:[library] includes ENTRY.md hint');
assert.match(quickDone,/read --path skills\/saas-landing\//,'compact use:[library] includes read --path hint');
assert.ok(!quickDone.includes('USAGE.md'),'library-system ready output omits absent USAGE.md');
assert.equal(requireReady(quickState).phase,'ready');
r=run('status','--state',quickState);
assert.match(r.stdout,/library\/skills\/saas-landing\/ENTRY\.md/,'status for compact use:[library] includes ENTRY.md hint');
assert.match(r.stdout,/read --path skills\/saas-landing\//,'status for compact use:[library] includes read --path hint');
assert.ok(!r.stdout.includes('USAGE.md'),'status omits absent USAGE.md for library-system');

// --mode refine: 1 packet -> immediately READY, resumes existing ready state, rejects non-ready/unrelated files.
const refineState=join(dir,'refine-state.json');
r=run('begin','--state',refineState,'--mode','refine');
assert.equal(r.status,0,r.stderr);
assert.match(r.stdout,/CRAFT GUIDE 1\/1/,'refine mode emits a single packet');
assert.match(r.stdout,/READY\./,'refine mode lands directly in READY');
const refineLoaded=requireReady(refineState);
assert.equal(refineLoaded.mode,'refine');
assert.equal(refineLoaded.phase,'ready');
r=run('begin','--state',quickState,'--mode','refine');
assert.equal(r.status,0,'--mode refine can resume an existing READY state: '+r.stderr);
const unrelatedFile=join(dir,'unrelated-refine.json');
writeFileSync(unrelatedFile,'{"unrelated":true}');
assert.equal(run('begin','--state',unrelatedFile,'--mode','refine').status,2,'--mode refine rejects an unrelated existing file');

// No duplicate delivery of visual-concepts.md when use includes "visual-concept".
const vcUsePlan={visualPath:'direct',reason:'Check no duplicate base ref',tools:{generation:{status:'unavailable',evidence:'No image generator tool available'},viewing:{status:'available',evidence:'shot.mjs'}},visualContract:{source:'project-brand',brandSource:'app.css'},use:['visual-concept','tokens']};
const vcUseExtra=validatePlan(vcUsePlan);
assert.ok(!vcUseExtra.includes('references/visual-concepts.md'),'use:[visual-concept] does not re-queue base visual-concepts.md');
const vcUseGuide=curriculum(['references/visual-concepts.md',...vcUseExtra]);
assert.ok(!vcUseGuide.pages.slice(vcUseGuide.baseCount).some(p=>p.source.includes('visual-concepts.md')),'curriculum excludes base visual-concepts.md from detail packets');

// Short brandSource (e.g. app.css) accepted; < 3 chars rejected.
assert.doesNotThrow(()=>validatePlan({...vcUsePlan,visualContract:{source:'project-brand',brandSource:'app.css'}}),'short brandSource like app.css is accepted');
assert.throws(()=>validatePlan({...vcUsePlan,visualContract:{source:'project-brand',brandSource:'ab'}}),/brandSource/,'brandSource shorter than 3 chars rejected');

// parseCraftRequires respects inCraft block scope.
assert.deepEqual(parseCraftRequires('---\ncraft:\n  requires:\n    - typography\n    - form-validation\n---\n'),['typography','form-validation']);
assert.deepEqual(parseCraftRequires('---\nother:\n  requires:\n    - ignored-rule\ncraft:\n  requires: [color, anti-ai-slop]\n---\n'),['color','anti-ai-slop']);
assert.deepEqual(parseCraftRequires('---\ncraft:\n  requires:\n    - color\nother:\n  requires:\n    - leaked-rule\n---\n'),['color'],'parseCraftRequires does not pick up requires outside craft block');

const mixedUseState=join(dir,'mixed-use-state.json');
r=run('begin','--state',mixedUseState);assert.equal(r.status,0,r.stderr);
finishPackets(mixedUseState,r.stdout);
const mixedUsePlan={visualPath:'direct',reason:'Mixed use+capabilities test',tools:{generation:{status:'unavailable',evidence:'none'},viewing:{status:'available',evidence:'shot.mjs'}},visualContract:vc,entryId:'saas-landing',use:['library','tokens'],capabilities:{tokens:{choice:'skip',evidence:'Static snippet only'}}};
r=run('decide','--state',mixedUseState,'--json',JSON.stringify(mixedUsePlan));
assert.equal(r.status,0,r.stderr);
const mixedUseDone=finishPackets(mixedUseState,r.stdout);
assert.match(mixedUseDone,/library\/skills\/saas-landing\/ENTRY\.md/,'mixed plan with use:[library] includes ENTRY.md hint');
assert.match(mixedUseDone,/read --path skills\/saas-landing\//,'mixed plan with use:[library] includes read --path hint');
r=run('status','--state',mixedUseState);
assert.match(r.stdout,/library\/skills\/saas-landing\/ENTRY\.md/,'status for mixed plan includes ENTRY.md hint');
assert.match(r.stdout,/read --path skills\/saas-landing\//,'status for mixed plan includes read --path hint');

const mixedState=join(dir,'mixed-state.json');
r=run('begin','--state',mixedState);assert.equal(r.status,0,r.stderr);
finishPackets(mixedState,r.stdout);
const mixedPlan={visualPath:'direct',reason:'Mixed plan test',tools:{generation:{status:'unavailable',evidence:'none'},viewing:{status:'available',evidence:'shot.mjs'}},visualContract:vc,entryId:'saas-landing',use:['library','tokens'],capabilities:{library:{choice:'skip',evidence:'Only custom tokens'}}};
r=run('decide','--state',mixedState,'--json',JSON.stringify(mixedPlan));
assert.equal(r.status,0,r.stderr);
const mixedDone=finishPackets(mixedState,r.stdout);
assert.match(mixedDone,/READY\./);
assert.ok(!mixedDone.includes('library/skills/saas-landing/ENTRY.md'),'skip overrides use:[library] in readyOutput');
r=run('status','--state',mixedState);
assert.ok(!r.stdout.includes('library/skills/saas-landing/ENTRY.md'),'skip overrides use:[library] in status');

const oddDir=join(dir,"it's a dir"),oddState=join(oddDir,'state.json');mkdirSync(oddDir);
r=run('begin','--state',oddState);assert.equal(r.status,0,r.stderr);assert.ok(!r.stdout.includes('<skill>'));
const plan={visualPath:'direct',reason:'Existing component change',tools:{generation:{status:'unknown',evidence:'Not discovered'},viewing:{status:'available',evidence:'view_image'}},visualContract:{source:'project-brand',brandSource:'src/styles/tokens.css'},capabilities:Object.fromEntries(capabilities.map(c=>[c.id,{choice:'skip',evidence:'Not required by this fixture'}]))};
const planFile=join(dir,'plan.json');writeFileSync(planFile,JSON.stringify(plan));
assert.equal(run('next','--state',state,'--receipt','wrong').status,2,'next fails when not in reading phase');
// Ranked search: exact ids, compound English, mapped Russian, empty and unmapped queries.
const top=(query,n=1)=>searchCatalog(query).rows.slice(0,n).map(row=>row.id);
assert.deepEqual(top('saas-landing'),['saas-landing'],'exact id first');
assert.deepEqual(top('stripe'),['stripe'],'exact system id first');
assert.deepEqual(top('dashboard'),['dashboard']);
assert.deepEqual(top('saas landing page'),['saas-landing'],'every meaningful word outranks partial matches');
assert.ok(searchCatalog('saas landing page').ignored.includes('page'),'generic words do not decide coverage');
assert.equal(top('mobile onboarding app')[0],'mobile-onboarding');assert.ok(top('mobile onboarding app',3).includes('mobile-app'));
assert.deepEqual(top('pricing page'),['pricing-page']);
assert.equal(top('мобильное приложение онбординг')[0],'mobile-onboarding','Russian artifact words map to catalog terms');
assert.equal(top('финансовый отчёт')[0],'finance-report','ё is normalized');
assert.equal(top('панель аналитики')[0],'dashboard');
assert.equal(top('design system tokens tailwind')[0],'design-system','design system query resolves to dedicated design-system skill');
assert.equal(top('дизайн-система токены')[0],'design-system','Russian design-system query resolves to design-system skill');
assert.equal(top('библиотека компонентов')[0],'design-system','Russian component library query resolves to design-system skill');
const dsEntryOut=run('entry','--id','design-system');
assert.equal(dsEntryOut.status,0,dsEntryOut.stderr);
assert.match(dsEntryOut.stdout,/Design System Skill/,'entry --id design-system returns design-system ENTRY.md');
const dsListOut=run('read','--path','skills/design-system/');
assert.equal(dsListOut.status,0,dsListOut.stderr);
assert.match(dsListOut.stdout,/skills\/design-system\/references\/checklist\.md/,'design-system includes checklist.md');
assert.match(dsListOut.stdout,/skills\/design-system\/references\/token-architecture\.md/,'design-system includes token-architecture.md');
const mobileRows=searchCatalog('мобильный интерфейс').rows.map(r=>r.id);
const dIdx=mobileRows.indexOf('dashboard');
assert.ok(mobileRows.indexOf('mobile-app')>=0&&(dIdx===-1||mobileRows.indexOf('mobile-app')<dIdx),'mobile query ranks mobile-app above desktop dashboard');
assert.ok(searchCatalog('мониторинг накопитель').rows.some(r=>r.id==='dashboard'),'Russian RU stems map мониторинг and накопитель');
assert.ok(searchCatalog('форма регистрации').groups.some(g=>g.includes('form')),'Russian stem форм maps to form');
assert.ok(searchCatalog('инвойс').groups.some(g=>g.includes('invoice')),'Russian stem инвойс maps to invoice');
assert.deepEqual(searchCatalog('стать').unknown,['стать'],'Russian verb стать does not falsely match article');
assert.ok(searchCatalog('статья').groups.some(g=>g.includes('article')),'Russian noun статья maps to article');
assert.ok(top('кофейня лендинг',3).includes('saas-landing') && top('кофейня лендинг',5).includes('starbucks'),'partial matches still surface');
r=run('catalog','--query','кофейня лендинг');assert.equal(r.status,0,r.stderr);assert.match(r.stdout,/coffee\/cafe \+ landing/);assert.ok(r.stdout.includes(script+' entry --id ID'),'printed follow-up commands are absolute');
for(const args of [[],['--query','   '],['--query','для страницы']])assert.equal(run('catalog',...args).status,2,'no searchable query is an explicit error');
r=run('catalog','--query','фотограф');assert.equal(r.status,2);assert.match(r.stderr,/unmapped: фотограф/,'unmapped words are reported, not guessed');
assert.deepEqual(searchCatalog('презентация слайды').unknown,['презентация','слайды'],'out-of-scope deck/slides words remain unmapped');
assert.ok(!searchCatalog('browser automation').rows.some(row=>row.id==='agent-browser'),'non-design utilities excluded by default');
assert.ok(!searchCatalog('palette').rows.some(row=>row.summary.startsWith('Templated palette')),'templated palette stubs excluded by default');
// Library resources: complete pages and listings, never outside library/.
r=run('read','--path','skills/taste-skill/');assert.equal(r.status,0,r.stderr);assert.match(r.stdout,/skills\/taste-skill\/sections\/05-4-design-engineering/);
const sections='skills/taste-skill/sections/',long=readdirSync(join(skillRoot,'library',sections)).map(n=>sections+n).find(p=>libraryResource(p).pages.length>1);
const resource=libraryResource(long);assert.equal(resource.pages.join(''),readFileSync(join(skillRoot,'library',long),'utf8'),'pages reassemble the whole file');
r=run('read','--path','library/'+long,'--page','2');assert.equal(r.status,0,r.stderr);assert.ok(r.stdout.startsWith(`LIBRARY ${long} 2/${resource.pages.length}\n${resource.pages[1]}\nEND PAGE 2/`),'library/ prefix accepted; page body complete');
assert.equal(run('read','--path',long,'--page',String(resource.pages.length+1)).status,2);
r=run('entry','--id','taste-skill');assert.match(r.stdout,/decide delivers only this ENTRY\.md and its catalog craft files/);assert.match(r.stdout,/index; its content is in sections\//);assert.ok(r.stdout.includes(script+' read --path skills/taste-skill/'));
for(const bad of ['../SKILL.md','skills/../../SKILL.md',join(skillRoot,'SKILL.md'),'catalog.tsv','.','library/','skills/chat-motion-overlay/assets/avatar-library/male-bear-mint.png','skills/missing/ENTRY.md'])assert.throws(()=>libraryResource(bad),Error,bad);
const fake=join(dir,'library');mkdirSync(join(fake,'skills/x'),{recursive:true});writeFileSync(join(fake,'skills/x/ENTRY.md'),'inside');writeFileSync(join(dir,'outside.md'),'secret');
symlinkSync(join(dir,'outside.md'),join(fake,'skills/x/leak.md'));symlinkSync(dir,join(fake,'skills/x/up'));symlinkSync(join(fake,'skills'),join(fake,'skills/x/loop'));
assert.throws(()=>libraryResource('skills/x/leak.md',{root:fake}),/outside/,'symlinked file cannot escape');
assert.throws(()=>libraryResource('skills/x/up/outside.md',{root:fake}),/outside/,'symlinked directory cannot escape');
const listing=libraryResource('skills/x/',{root:fake}).pages.join('');assert.match(listing,/skills\/x\/ENTRY\.md/);assert.ok(!/leak|outside|secret/.test(listing),'listing omits escaping links; loops terminate');
assert.throws(()=>validatePlan({...plan,visualPath:'generated'}),/both/);
assert.throws(()=>validatePlan({...plan,visualContract:{source:'custom-spec',palette:'TBD',tonalPlan:'default',typography:'standard'}}),/palette|tonalPlan|typography/);
assert.throws(()=>validatePlan({...plan,visualContract:{source:'library-system',systemId:'nonexistent-sys',adaptation:'Valid adaptation text'}}),/systemId/);
const libExtra=validatePlan({...plan,visualContract:{source:'library-system',systemId:'stripe',adaptation:'Keep Stripe crisp light canvas and slate borders'}});
assert.ok(libExtra.includes('library/design-systems/stripe/DESIGN.md'),'library-system auto-delivers DESIGN.md');
assert.ok(libExtra.includes('library/design-systems/stripe/tokens.css'),'library-system auto-delivers tokens.css');
assert.ok(!libExtra.some(p=>p.endsWith('USAGE.md')),'library-system omits absent USAGE.md');
const customExtra=validatePlan({...plan,visualContract:{source:'custom-spec',palette:'oklch(0.98 0.005 90) canvas, oklch(0.2 0.01 90) ink, oklch(0.55 0.16 250) accent',tonalPlan:'All-light monochrome paper canvas with whitespace and typographic scale, single focal accent, no dark slabs',typography:'Golos Text + JetBrains Mono (Cyrillic + Latin)',inspiredBy:'directions.md#tech-utility'}});
assert.ok(customExtra.includes('library/directions.md'),'custom-spec with directions.md reference delivers directions.md');
const catRes=searchCatalog('fintech dashboard');
assert.ok(Array.isArray(catRes.systems)&&catRes.systems.length>=3,'searchCatalog returns systems');
assert.ok(Array.isArray(catRes.directions)&&catRes.directions.length>=1,'searchCatalog returns directions');
const catOut=run('catalog','--query','fintech dashboard');
assert.match(catOut.stdout,/Design systems \(use in visualContract\.systemId\):/,'catalog --query prints Design systems section');
assert.throws(()=>validatePlan({...plan,capabilities:{}}),/every/);
plan.capabilities.inspection.choice='use';
plan.capabilities.library.choice='use';plan.entryId='dashboard';
assert.throws(()=>validatePlan({...plan,entryId:'../../outside'}),/catalog/);
const dashPlanExtra=validatePlan(plan);
assert.equal(dashPlanExtra[dashPlanExtra.indexOf('library/skills/dashboard/ENTRY.md')+1],'library/craft/composition.md','dashboard delivers composition.md first in coreCraft');
assert.ok(dashPlanExtra.includes('library/craft/typography.md'),'dashboard plan includes typography.md');
assert.ok(dashPlanExtra.includes('library/craft/typography-hierarchy.md'),'dashboard plan includes typography-hierarchy.md');
assert.ok(!dashPlanExtra.includes('library/craft/typography-hierarchy-editorial.md'),'dashboard plan excludes editorial hierarchy');
assert.ok(dashPlanExtra.includes('library/craft/color.md'),'dashboard plan includes color.md');
assert.ok(dashPlanExtra.includes('library/craft/state-coverage.md'));
const dsPlanExtra=validatePlan({...plan,entryId:'design-system'});
assert.equal(dsPlanExtra[dsPlanExtra.indexOf('library/skills/design-system/ENTRY.md')+1],'library/craft/composition.md','design-system delivers composition.md first in coreCraft');
assert.ok(dsPlanExtra.includes('library/craft/state-coverage.md'),'design-system includes state-coverage.md');
assert.ok(dsPlanExtra.includes('library/craft/animation-discipline.md'),'design-system includes opt-in animation-discipline.md');
assert.ok(dsPlanExtra.includes('library/craft/accessibility-baseline.md'),'design-system includes accessibility-baseline.md');
for(const interactiveId of ['web-prototype','mobile-app']){
 assert.ok(validatePlan({...plan,entryId:interactiveId}).includes('library/craft/animation-discipline.md'),`${interactiveId} includes opt-in animation-discipline.md`);
}
for(const staticId of ['invoice','poster-hero']){
 assert.ok(!validatePlan({...plan,entryId:staticId}).includes('library/craft/animation-discipline.md'),`${staticId} keeps animation-discipline.md opt-in`);
}
const saasPlanExtra=validatePlan({...plan,entryId:'saas-landing'});
assert.equal(saasPlanExtra[saasPlanExtra.indexOf('library/skills/saas-landing/ENTRY.md')+1],'library/craft/composition.md','saas-landing delivers composition.md first in coreCraft');
assert.ok(saasPlanExtra.includes('library/craft/typography-hierarchy-editorial.md'),'saas-landing includes editorial hierarchy');
const catalogRows=readFileSync(join(skillRoot,'library/catalog.tsv'),'utf8').trim().split('\n').slice(1).map(l=>l.split('\t'));
const directionIds=catalogRows.filter(c=>c[0]==='direction').map(c=>c[1]);
assert.deepEqual([...directionIds].sort(),['atmospheric-spatial','brutalist-experimental','chromatic-swiss','dark-precision','editorial-monocle','human-approachable','modern-minimal','tactile-architectural','tech-utility'],'all 9 visual directions are indexed in catalog.tsv');
const allSkillIds=catalogRows.filter(c=>c[0]==='skill').map(c=>c[1]);
const t0=Date.now();
for(const id of allSkillIds){
 const out=validatePlan({...plan,entryId:id});
 assert.equal(out[out.indexOf(`library/skills/${id}/ENTRY.md`)+1],'library/craft/composition.md',`${id} delivers composition.md first in coreCraft`);
 assert.ok(out.includes('library/craft/typography-hierarchy.md'),`${id} includes typography-hierarchy.md`);
 if(id==='saas-landing')assert.ok(out.includes('library/craft/typography-hierarchy-editorial.md'),'saas-landing includes editorial hierarchy');
}
assert.ok(Date.now()-t0<500,`validatePlan across all ${allSkillIds.length} skills completed in <500ms`);
writeFileSync(planFile,JSON.stringify(plan));
const dashDecide=run('decide','--state',state,'--plan',planFile);
assert.equal(dashDecide.status,0,dashDecide.stderr);
const dashDone=finishPackets(state,dashDecide.stdout);
assert.match(dashDone,/READY\./,'dashboard plan reaches READY after details');
assert.equal(requireReady(state).phase,'ready');
r=run('status','--state',state);assert.match(r.stdout,/plus library\/skills\/dashboard\/ENTRY\.md and its craft files/);assert.match(r.stdout,/Not delivered automatically: the other files of skills\/dashboard\//);assert.ok(!r.stdout.includes('Selected entry and craft rules are included'),'READY names what was delivered');
const good=readFileSync(state,'utf8');const broken=JSON.parse(good);broken.edition='old';writeFileSync(state,JSON.stringify(broken));assert.throws(()=>requireReady(state),/changed/);writeFileSync(state,good);
const html=join(dir,'index.html');writeFileSync(html,'<!doctype html><p>fixture</p>');
const calls=[];
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
let latest;
const capture=console.log;console.log=value=>{latest=JSON.parse(value);};
const evidence=(options={})=>(_cmd,args)=>{
 calls.push(args);
 const rawSource=args[0].endsWith('/tokens.mjs')?args[2]:args[1];
 const source=rawSource.replace(/[?#].*$/,'');
 const widths=args[args.indexOf('--width')+1].split(',').map(Number);
 const sourceHash=digest(readFileSync(source));
 if(args[0].endsWith('/tokens.mjs')){
  const findings=options.tokenCodes?options.tokenCodes.map(code=>({code,message:'fixture warning',line:1,selector:'p'})):options.tokenWarnings?[{code:'literal',message:'fixture warning',line:1,selector:'p'}]:[];
  return {status:options.tokenExit??0,stdout:JSON.stringify({schemaVersion:1,source,sourceSha256:sourceHash,widths,browserAvailable:options.browser!==false,findings})};
 }
 const output=args[args.indexOf('--out')+1];
 for(const width of widths){
  const png=widths.length>1?output.replace('.png','-'+width+'.png'):output;
  const bytes=Buffer.from('test-only image evidence');writeFileSync(png,bytes);
  const strips=[];
  if(options.withStrips){
   const stripPath=png.replace('.png','-s1.png');
   const stripBytes=Buffer.from('strip-1-evidence');writeFileSync(stripPath,stripBytes);
   strips.push({index:1,y:0,width,height:900,screenshot:stripPath,screenshotSha256:digest(stripBytes)});
  }
  writeFileSync(png.replace('.png','.json'),JSON.stringify({schemaVersion:1,sourceSha256:options.stale?'stale':sourceHash,viewport:{width,height:width<600?844:900},capture:{width,height:width<600?844:900,documentHeight:width<600?844:900,fullDocument:true,limited:false},screenshot:png,strips,screenshotSha256:options.badPng?'mismatch':digest(bytes),findings:options.review?[{code:'possible-occlusion',severity:'review',selector:'#cta',message:'inspect'}]:[]}));
 }
 return {status:options.inspectExit??0,stdout:'captured'};
};
try{
 assert.equal(verify([html,'--state',state,'--width','1440','--fit'],evidence({tokenExit:1,tokenWarnings:true})),1,'warnings cannot pass');
 assert.equal(calls.length,2,'render still runs when tokens fail');
 assert.equal(latest.counts.tokenWarnings,1);assert.equal(latest.counts.renderErrors,0);
 assert.equal(latest.diagnostics[0].code,'literal');assert.ok(latest.diagnostics[0].repair);assert.match(latest.repeatCommand,/--fit/);
 assert.ok(calls.every(a=>a.includes('--strict')));assert.ok(calls[1].includes('--fit'));
 assert.equal(latest.status,'failed','validation findings fail without counting as a check failure');assert.equal(latest.counts.checkFailures,0);
 assert.ok(!calls[1].includes('--full'),'a fixed --fit frame is not widened to the whole document');
 assert.equal(verify([html,'--state',state],evidence({browser:false})),1,'missing browser incomplete even with zero exit');
 assert.equal(latest.status,'incomplete');
 assert.equal(verify([html,'--state',state],()=>({status:0,stdout:'pass'})),1,'missing structured reports fail closed');
 assert.equal(verify([html,'--state',state],evidence({tokenWarnings:true})),1,'findings fail even with zero child exit');
 assert.equal(verify([html,'--state',state],evidence({stale:true})),1,'stale source evidence fails');
 assert.equal(verify([html,'--state',state],evidence({badPng:true})),1,'changed PNG evidence fails');
 assert.equal(verify([html,'--state',state],evidence({review:true})),1,'unresolved review findings block pass with exit 1');
 assert.equal(latest.passed,false);assert.equal(latest.technicalPassed,true);assert.equal(latest.reviewResolved,false);assert.equal(latest.clean,false);assert.equal(latest.counts.renderReviews,2);assert.equal(latest.counts.unresolvedReviews,2);assert.equal(latest.status,'needs-review');
 const resFile=join(dir,'resolutions.json');
 // Bulk waiver without selector/width must be rejected.
 writeFileSync(resFile,JSON.stringify({version:1,sourceSha256:digest(readFileSync(html)),items:[{code:'possible-occlusion',resolution:'verified-after-scroll',rationale:'Attempting bulk waiver without width or selector.',evidence:'frame-1440-s2.png shows button unobstructed'}]}));
 assert.equal(verify([html,'--state',state,'--resolutions',resFile],evidence({review:true})),1,'bulk resolution without width is rejected');
 writeFileSync(resFile,JSON.stringify({version:1,sourceSha256:digest(readFileSync(html)),items:[
  {code:'possible-occlusion',selector:'#cta',width:1440,resolution:'verified-after-scroll',rationale:'Verified in desktop full-page and strip PNGs that sticky header clears on scroll.',evidence:'frame-1440-s2.png shows #cta unobstructed'},
  {code:'possible-occlusion',selector:'#cta',width:390,resolution:'verified-after-scroll',rationale:'Verified in mobile full-page and strip PNGs that sticky header clears on scroll.',evidence:'frame-390-s2.png shows #cta unobstructed'},
 ]}));
 assert.equal(verify([html,'--state',state,'--resolutions',resFile],evidence({review:true})),0,'valid --resolutions with explicit selector and width unblocks pass');
 assert.equal(latest.passed,true);assert.equal(latest.technicalPassed,true);assert.equal(latest.reviewResolved,true);assert.equal(latest.clean,false);assert.equal(latest.status,'passed');assert.equal(latest.counts.unresolvedReviews,0);assert.equal(latest.acceptedReviews.length,2);
 assert.match(latest.repeatCommand,/--resolutions/,'repeatCommand retains --resolutions');
 // --mode refine state is accepted by verify.mjs.
 assert.equal(verify([html,'--state',refineState,'--width','1440'],evidence()),0,'--mode refine state is accepted by verify.mjs');
 writeFileSync(html,'<!doctype html><p>fixture edited</p>');
 assert.equal(verify([html,'--state',state,'--resolutions',resFile],evidence({review:true})),1,'stale sourceSha256 in --resolutions is rejected');
 assert.equal(latest.passed,false);assert.equal(latest.technicalPassed,false);assert.equal(latest.status,'incomplete');assert.ok(latest.resolutionsError);
 calls.length=0;
 assert.equal(verify([html,'--state',state,'--theme','dark'],evidence()),0);
 assert.ok(calls[0].includes('--theme')&&calls[0][calls[0].indexOf('--theme')+1]==='dark','explicit --theme is forwarded to primary tokens.mjs check');
 writeFileSync(html,'<!doctype html><p>fixture</p>');
 calls.length=0;
 assert.equal(verify([html,'--state',state,'--strict'],evidence()),0);
 assert.equal(latest.clean,true);assert.deepEqual(latest.counts,{tokenWarnings:0,renderErrors:0,renderReviews:0,unresolvedReviews:0,checkFailures:0});
 assert.ok(calls.every(a=>a.includes('1440,390')),'default viewports match across checks');
 assert.ok(calls.every(a=>a.filter(x=>x==='--strict').length===1),'strict is normalized');
 assert.equal(latest.status,'passed');assert.ok(calls[1].includes('--full'),'ordinary pages capture the whole document');assert.ok(latest.repeatCommand.includes('--full'));
 calls.length=0;verify([html,'--state',state,'--at','#detail'],evidence());assert.ok(!calls[1].includes('--full'),'an explicit --at target keeps its requested capture');
 await assert.rejects(()=>verify([html,'--state',state,'--out',html]),/owns/,'cannot overwrite input');
 await assert.rejects(()=>verify([html,'--state',state,'--width','390,390']),/distinct/);
 const runner=evidence();
 assert.equal(verify([html,'--state',state],(cmd,args)=>{const result=runner(cmd,args);writeFileSync(html,'changed');return result;}),1,'mutation invalidates evidence');
 writeFileSync(html,'<!doctype html><p>fixture</p>');
 calls.length=0;
 assert.equal(verify([html+'?tab=billing#plan','--state',state,'--width','480','--mode','desktop','--fit'],evidence()),0);
 assert.ok(calls[0].includes(html+'?tab=billing#plan')&&calls[0].includes('--mode')&&calls[0][calls[0].indexOf('--mode')+1]==='desktop','tokens receives query/fragment and --mode');
 assert.ok(calls[1].includes(html+'?tab=billing#plan')&&calls[1].includes('--mode')&&calls[1][calls[1].indexOf('--mode')+1]==='desktop','inspect receives query/fragment and --mode');
 assert.equal(latest.source,html);
 assert.ok(latest.repeatCommand.includes('?tab=billing#plan'),'repeatCommand preserves query and fragment');
 assert.ok(existsSync(latest.report) && latest.report.startsWith(join(dir,'.craft-verification')) && latest.report.endsWith('summary.json'),'summary written to isolated subdir under .craft-verification');

 // Calibration stage: unused-token and mutation-no-effect defer; literal still fails; --full omitted.
 calls.length=0;
 assert.equal(verify([html,'--state',state,'--stage','calibrate','--width','1440,390'],evidence({tokenExit:1,tokenCodes:['unused-token','mutation-no-effect']})),0,'calibrate defers unused-token and mutation-no-effect');
 assert.equal(latest.stage,'calibrate');
 assert.equal(latest.deferredInCalibrate.length,2);
 assert.ok(!calls[1].includes('--full'),'calibrate captures first screen without --full');
 assert.match(latest.repeatCommand,/'--stage' 'calibrate'/,'calibrate repeatCommand retains --stage calibrate');
 assert.equal(verify([html,'--state',state,'--stage','calibrate'],evidence({tokenExit:1,tokenCodes:['literal']})),1,'literal remains blocking in calibrate');

 // Strips propagation and isolated subdirs in .craft-verification.
 assert.equal(verify([html,'--state',state,'--width','1440'],evidence({withStrips:true})),0);
 assert.equal(latest.frames[0].strips.length,1);
 assert.ok(existsSync(latest.frames[0].strips[0].screenshot));
 const firstReportPath=latest.report;
 const otherHtml=join(dir,'pricing.html');writeFileSync(otherHtml,'<!doctype html><p>pricing</p>');
 assert.equal(verify([otherHtml,'--state',state,'--width','1440'],evidence()),0);
 assert.ok(existsSync(firstReportPath),'verifying another file preserves sibling report subdir');
 // Failed check preserves previous successful subdir for same key.
 assert.equal(verify([otherHtml,'--state',state,'--width','1440'],()=>({status:2,stdout:'',stderr:'boom'})),1);
 assert.equal(readdirSync(join(dir,'.craft-verification')).filter(n=>n.startsWith('pricing--')).length,2,'failed run does not delete previous run');
 // Prefix-sharing files (index.html vs index-v2.html) never delete each other's reports; --bogus creates no directory.
 const idxV2=join(dir,'index-v2.html'), idx=join(dir,'index.html');
 writeFileSync(idxV2,'<!doctype html><p>v2</p>'); writeFileSync(idx,'<!doctype html><p>v1</p>');
 assert.equal(verify([idxV2,'--state',state,'--width','1440'],evidence()),0);
 const v2Report=latest.report;
 assert.equal(verify([idx,'--state',state,'--width','1440'],evidence()),0);
 assert.ok(existsSync(v2Report),'verifying index.html preserves index-v2.html report');
 const beforeBogus=readdirSync(join(dir,'.craft-verification')).length;
 assert.throws(()=>verify([idx,'--state',state,'--bogus'],evidence()),/Unknown option/);
 assert.equal(readdirSync(join(dir,'.craft-verification')).length,beforeBogus,'invalid flag creates no verification subdir');
}finally{console.log=capture;rmSync(dir,{recursive:true,force:true});}
console.log(`guide: packet completeness, bounded unicode, receipts, recovery, stale editions, route coverage, ranked search, library reading, conditional details and combined-check failures passed (${curriculum().pages.length} base packets)`);
