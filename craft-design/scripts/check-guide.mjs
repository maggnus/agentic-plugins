#!/usr/bin/env node
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,writeFileSync,rmSync,existsSync,readdirSync,mkdirSync,symlinkSync,statSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {curriculum,splitText,capabilities,requireReady,validatePlan,skillRoot,PAGE_BYTES,PACKET_FILENAME,PACKET_STDOUT_THRESHOLD,PACKET_FILE_THRESHOLD_BYTES,packetFilePath,searchCatalog,libraryResource,parseCraftRequires,parseCoreSections,sectionsForEntry} from '../skills/craft-design/scripts/craft-guide.mjs';
import {verify,VERIFY_STDOUT_BUDGET_BYTES} from '../skills/craft-design/scripts/verify.mjs';
import {issueInvocation,consumeInvocation,statelessPacketDirectory} from '../skills/craft-design/scripts/guide-runtime.mjs';
import {words} from '../hooks/guard.mjs';

assert.deepEqual([...new Set(capabilities.flatMap(c=>c.commands))].sort(),readdirSync(join(skillRoot,'scripts')).filter(p=>p.endsWith('.mjs')).sort(),'every script has a capability-map home');
assert.equal(PAGE_BYTES,64000,'PAGE_BYTES raised to 64000 so base and detail packets arrive in one compact chunk');
const capById=new Map(capabilities.map(c=>[c.id,c]));
assert.deepEqual(capById.get('inspection').details,[],'inspection.md removed from default inspection.details');
assert.ok(capById.get('scenarios').details.includes('references/inspection.md'),'inspection.md retained in scenarios.details');
assert.deepEqual(capById.get('library').details,[],'conventions.md removed from default library.details');
assert.ok(capById.get('components').details.includes('references/conventions.md'),'conventions.md retained in components.details');
const capText=JSON.stringify(capabilities);
assert.match(capText,/--stage sketch/,'capabilities.json mentions --stage sketch');
assert.match(capText,/overview-1440\.png/,'capabilities.json mentions overview-1440.png');
assert.match(capText,/overview-390\.png/,'capabilities.json mentions overview-390.png');
assert.match(capText,/--only tokens/,'capabilities.json mentions --only tokens');
assert.match(capText,/--keep-history/,'capabilities.json mentions --keep-history');
assert.match(capText,/--packet-file/,'capabilities.json mentions --packet-file');
assert.match(capText,/\.craft-guide-packet\.md/,'capabilities.json mentions .craft-guide-packet.md');
assert.match(capText,/read --path .*--pick|read --pick/,'capabilities.json mentions batch read --pick');

const baseCurriculum=curriculum();
assert.ok(baseCurriculum.pages.length>=1&&baseCurriculum.pages.length<=2,'base curriculum packs verbatim references into 1-2 base packets');
assert.ok(baseCurriculum.pages.every(p=>Buffer.byteLength(p.body)<=PAGE_BYTES),'every base packet is <= PAGE_BYTES');
const baseJoined=baseCurriculum.pages.map(p=>p.body.replace(/^=== [^\n]+ ===\n/gm,'')).join('');
for(const ref of ['references/charter.md','references/charter-craft.md']){
 assert.ok(baseJoined.includes(readFileSync(join(skillRoot,ref),'utf8')),`${ref} included 100% verbatim in base packets`);
}
assert.ok(!baseJoined.includes(readFileSync(join(skillRoot,'references/visual-concepts.md'),'utf8')),'visual-concepts.md is omitted from unconditional base packets');
assert.deepEqual([...new Set(['charter.md','charter-craft.md','visual-concepts.md',...capabilities.flatMap(c=>c.details).map(p=>p.slice('references/'.length))])].sort(),readdirSync(join(skillRoot,'references')).filter(p=>p.endsWith('.md')).sort(),'every reference is accounted for across base, conditional, and capability details');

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
const readFullOut=(statePath,stdout)=>{
 const m=stdout.match(/^Packet file: (.+?) \(\d+ bytes\)$/m);
 if(m&&existsSync(m[1]))return readFileSync(m[1],'utf8');
 return stdout;
};
const finishPackets=(statePath,firstOut,extraArgs=[])=>{
 let out=firstOut;
 while(true){
  const full=readFullOut(statePath,out);
  const m=full.match(/Receipt: ([0-9a-f-]+)/);
  if(!m)break;
  const nr=run('next','--state',statePath,'--receipt',m[1],...extraArgs);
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
const catalogRowsInit=readFileSync(join(skillRoot,'library/catalog.tsv'),'utf8').trim().split('\n').slice(1).map(l=>l.split('\t'));
const allDirectionIds=catalogRowsInit.filter(c=>c[0]==='direction').map(c=>c[1]);
const baseDoneRaw=finishPackets(state,r.stdout);
const baseDone=readFullOut(state,baseDoneRaw);
assert.match(baseDone,/BASE COMPLETE/,'next loop reaches BASE COMPLETE');
assert.match(baseDone,/saas-landing/,'begin --query surfaces catalog matches at BASE COMPLETE');
assert.match(baseDone,/"regime":"editorial\|instrument\|publication"/,'choose prompt documents regime field');
assert.match(baseDone,/"visualPath":"generated\|reference\|direct"/,'choose prompt does not blindly nudge direct first');
for(const dId of allDirectionIds){
 assert.ok(baseDone.includes(`direction ${dId} `),`choose with --query displays direction ${dId} before decide`);
}
assert.equal(JSON.parse(readFileSync(state)).phase,'choose','completed base packets land in choose');
assert.ok(baseDone.includes(script+' read --path skills/ID/ --state '+state),'selection names the absolute library reader with --state propagated');

const quickState=join(dir,'quick-state.json');
r=run('begin','--state',quickState);assert.equal(r.status,0,r.stderr);
const noQueryChoose=readFullOut(quickState,finishPackets(quickState,r.stdout));
for(const dId of allDirectionIds){
 assert.ok(noQueryChoose.includes(`direction ${dId} `),`choose without --query also displays direction ${dId} before decide`);
}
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

// Default compact-card + packet-file delivery (> 14 KB threshold), --inline opt-in, persisted packetMode,
// Receipt ONLY inside .craft-guide-packet.md (never in compact stdout), stateless temp packet files, and symlink refusal.
{
 assert.equal(PACKET_STDOUT_THRESHOLD,14000,'PACKET_STDOUT_THRESHOLD is 14000 B');
 assert.equal(PACKET_FILE_THRESHOLD_BYTES,14000,'PACKET_FILE_THRESHOLD_BYTES aliases PACKET_STDOUT_THRESHOLD');
 const head500=s=>Buffer.from(s,'utf8').subarray(0,500).toString('utf8');
 const tail500=s=>{const b=Buffer.from(s,'utf8');return b.subarray(Math.max(0,b.length-500)).toString('utf8');};

 // 1) Default auto mode (> 14 KB): compact stdout <= 1800 B, Receipt ONLY in .craft-guide-packet.md, auto-cleanup on READY.
 const defDir=join(dir,'packet-default');mkdirSync(defDir,{recursive:true});
 const defState=join(defDir,'.craft-guide.json');
 const defPacket=packetFilePath(defState);
 assert.equal(defPacket,join(defDir,PACKET_FILENAME));
 let pr=run('begin','--state',defState,'--query','saas landing');
 assert.equal(pr.status,0,pr.stderr);
 assert.equal(existsSync(defPacket),true,'default begin (>14 KB) writes .craft-guide-packet.md alongside state');
 if(process.platform!=='win32'){
  assert.equal(statSync(defPacket).mode&0o777,0o600,'.craft-guide-packet.md is written with mode 0o600');
 }
 assert.ok(Buffer.byteLength(pr.stdout,'utf8')<=1800,`default begin stdout stays <= 1800 B (got ${Buffer.byteLength(pr.stdout,'utf8')} B)`);
 const baseSaved=JSON.parse(readFileSync(defState,'utf8'));
 assert.equal(baseSaved.packetMode,'auto','default begin persists packetMode: auto');
 assert.ok(!pr.stdout.includes('Receipt:'),'default compact stdout NEVER prints Receipt:');
 assert.ok(!pr.stdout.includes(baseSaved.pending),'default compact stdout NEVER prints literal receipt UUID');
 assert.ok(pr.stdout.includes(defPacket),'default compact stdout prints absolute packet path');
 const baseFullFromFile=readFileSync(defPacket,'utf8');
 assert.ok(Buffer.byteLength(baseFullFromFile,'utf8')>PACKET_STDOUT_THRESHOLD,'base packet exceeds 14 KB threshold');
 assert.ok(baseFullFromFile.startsWith('CRAFT GUIDE 1/'),'packet file starts with exact packet header');
 assert.ok(baseFullFromFile.includes(readFileSync(join(skillRoot,'references/charter.md'),'utf8')),'packet file contains full verbatim charter.md');
 assert.ok(baseFullFromFile.includes(readFileSync(join(skillRoot,'references/charter-craft.md'),'utf8')),'packet file contains full verbatim charter-craft.md');
 assert.ok(baseFullFromFile.includes(`Receipt: ${baseSaved.pending}`),'packet file contains real Receipt: UUID');
 assert.ok(baseFullFromFile.includes(`--ack-base ${baseSaved.pending}`),'final base packet advertises 2-call Fast path decide --ack-base');
 assert.ok(!baseFullFromFile.includes('[Packet file:'),'packet file stores pure packet body without notice wrapper');
 const defChooseOut=finishPackets(defState,pr.stdout);
 assert.ok(Buffer.byteLength(defChooseOut,'utf8')<=PACKET_STDOUT_THRESHOLD,`default choose stdout stays <= ${PACKET_STDOUT_THRESHOLD} B (got ${Buffer.byteLength(defChooseOut,'utf8')} B)`);

 pr=run('decide','--state',defState,'--json',JSON.stringify(quickPlan));
 assert.equal(pr.status,0,pr.stderr);
 assert.equal(existsSync(defPacket),true,'default decide (>7.5 KB) writes detail packet to .craft-guide-packet.md');
 assert.ok(Buffer.byteLength(pr.stdout,'utf8')<=1800,`default decide stdout stays <= 1800 B (got ${Buffer.byteLength(pr.stdout,'utf8')} B)`);
 const detailSaved=JSON.parse(readFileSync(defState,'utf8'));
 assert.ok(!pr.stdout.includes('Receipt:')&&!pr.stdout.includes(detailSaved.pending),'default decide compact stdout hides receipt UUID');
 const detail1Text=readFileSync(defPacket,'utf8');
 assert.ok(detail1Text.includes(`Receipt: ${detailSaved.pending}`),'detail packet file contains real Receipt: UUID');
 const defDone=finishPackets(defState,pr.stdout);
 assert.match(defDone,/READY\./,'default compact packet flow reaches READY');
 assert.match(defDone,/overview-1440\.png.*overview-390\.png.*flaggedStrips/,'READY guidance uses tiered visual inspection contract');
 assert.equal(existsSync(defPacket),false,'READY automatically removes .craft-guide-packet.md');

 // 1b) --inline opt-in mode: persists packetMode: 'inline' in state, emits full inline stdout across begin/status/decide.
 const inlineDir=join(dir,'packet-inline');mkdirSync(inlineDir,{recursive:true});
 const inlineState=join(inlineDir,'.craft-guide.json');
 const inlinePacket=packetFilePath(inlineState);
 pr=run('begin','--state',inlineState,'--inline');
 assert.equal(pr.status,0,pr.stderr);
 assert.equal(JSON.parse(readFileSync(inlineState,'utf8')).packetMode,'inline','--inline persists packetMode: inline');
 assert.equal(existsSync(inlinePacket),true,'--inline (>7.5 KB) still mirrors .craft-guide-packet.md');
 assert.ok(pr.stdout.includes(readFileSync(inlinePacket,'utf8').trimEnd()),'--inline stdout prints full packet verbatim');
 assert.ok(head500(pr.stdout).includes(`[Packet file: ${inlinePacket}`)&&tail500(pr.stdout).includes(`[Packet file: ${inlinePacket}`),'--inline shows packet file notice in head and tail');
 // Subsequent status WITHOUT --inline honors persisted packetMode: inline.
 const inlineStatus=run('status','--state',inlineState);
 assert.equal(inlineStatus.status,0,inlineStatus.stderr);
 assert.ok(inlineStatus.stdout.includes(readFileSync(inlinePacket,'utf8').trimEnd()),'persisted packetMode: inline keeps full inline output on status without repeating --inline');
 finishPackets(inlineState,pr.stdout);
 pr=run('decide','--state',inlineState,'--json',JSON.stringify(quickPlan));
 assert.equal(pr.status,0,pr.stderr);
 assert.ok(pr.stdout.includes(readFileSync(inlinePacket,'utf8').trimEnd()),'persisted packetMode: inline keeps full inline output on decide');
 const inlineDone=finishPackets(inlineState,pr.stdout);
 assert.match(inlineDone,/READY\./);
 assert.equal(existsSync(inlinePacket),false,'--inline READY removes .craft-guide-packet.md');
 assert.equal(run('begin','--state',join(dir,'both-flags.json'),'--inline','--packet-file').status,2,'cannot combine --inline and --packet-file');

 // Single large detail packet (> 7.5 KB, e.g. scenarios) also writes packet file and cleans up on READY.
 const singleLargeDir=join(dir,'packet-single-large');mkdirSync(singleLargeDir,{recursive:true});
 const singleLargeState=join(singleLargeDir,'.craft-guide.json');
 const singleLargePacket=packetFilePath(singleLargeState);
 pr=run('begin','--state',singleLargeState);assert.equal(pr.status,0,pr.stderr);
 finishPackets(singleLargeState,pr.stdout);
 const scenPlan={visualPath:'direct',reason:'Single large detail packet test',tools:{generation:{status:'unknown',evidence:'not checked'},viewing:{status:'available',evidence:'shot.mjs'}},visualContract:{source:'project-brand',brandSource:'app.css'},use:['scenarios']};
 pr=run('decide','--state',singleLargeState,'--json',JSON.stringify(scenPlan));
 assert.equal(pr.status,0,pr.stderr);
 assert.equal(existsSync(singleLargePacket),true,'single >7.5 KB detail packet writes .craft-guide-packet.md before READY');
 assert.ok(Buffer.byteLength(pr.stdout,'utf8')<=1800,'single >7.5 KB detail packet emits compact stdout <= 1800 B');
 const singleLargeDone=finishPackets(singleLargeState,pr.stdout);
 assert.match(singleLargeDone,/READY\./,'single large detail packet reaches READY after receipt');
 assert.equal(existsSync(singleLargePacket),false,'single large detail packet cleans up .craft-guide-packet.md on READY');

 // 1c) B5: Fast 2-call startup: begin -> decide --ack-base <receipt> lands DIRECTLY in READY in exactly 2 calls (NO next call!),
 // including editorial-landing (~18-22 KB single detail packet) and --no-guard / --packet-file variants; wrong receipt fails closed.
 {
  const ackDir=join(dir,'fast-ack-start');mkdirSync(ackDir,{recursive:true});
  const ackState=join(ackDir,'.craft-guide.json');
  const ackPacket=packetFilePath(ackState);
  pr=run('begin','--state',ackState,'--query','chess club landing');
  assert.equal(pr.status,0,pr.stderr);
  const ackBaseBody=readFullOut(ackState,pr.stdout);
  assert.match(ackBaseBody,/editorial-landing/,'begin --query chess club landing surfaces editorial-landing right inside base packet');
  for(const dId of allDirectionIds)assert.ok(ackBaseBody.includes(`direction ${dId} `),`final base packet lists direction ${dId} for 2-call decide --ack-base`);
  const ackReceipt=ackBaseBody.match(/Receipt: ([0-9a-f-]+)/)?.[1];
  assert.ok(ackReceipt,'final base packet contains receipt for --ack-base');
  const ackPlan={regime:'editorial',visualPath:'direct',reason:'Fast 2-call club landing',tools:{generation:{status:'unavailable',evidence:'none'},viewing:{status:'available',evidence:'shot.mjs'}},visualContract:{source:'custom-spec',palette:'Walnut #12100E, ivory #F1EFEA, brass #B88D44',tonalPlan:'Nocturnal hero + warm paper editorial spread',typography:'Cormorant Garamond + Manrope',inspiredBy:'directions.md#nocturnal-tactile'},entryId:'editorial-landing',use:['library','tokens','inspection','preview']};
  assert.equal(run('decide','--state',ackState,'--ack-base','wrong-receipt','--json',JSON.stringify(ackPlan)).status,2,'decide --ack-base rejects wrong receipt');
  assert.equal(run('decide','--state',ackState,'--json',JSON.stringify(ackPlan)).status,2,'decide without --ack-base still rejects unacknowledged base reading phase');
  pr=run('decide','--state',ackState,'--ack-base',ackReceipt,'--json',JSON.stringify(ackPlan));
  assert.equal(pr.status,0,pr.stderr);
  const ackSaved=JSON.parse(readFileSync(ackState,'utf8'));
  const ackGuide=curriculum(ackSaved.extra);
  assert.equal(ackGuide.pages.length-ackGuide.baseCount,1,'editorial-landing detail bundle fits into 1 compact detail packet at PAGE_BYTES=64000');
  assert.equal(ackSaved.phase,'ready','B5: begin -> decide --ack-base reaches phase=ready directly in 2 calls (no 3rd next call)');
  assert.equal(ackSaved.pending,null,'B5: no pending receipt remains after 2-call decide --ack-base');
  assert.equal(requireReady(ackState).phase,'ready');
  assert.match(pr.stdout,/Editorial Landing/,'B5: 2-call decide stdout delivers editorial-landing ENTRY.md body directly');
  assert.match(pr.stdout,/READY\./,'B5: 2-call decide stdout ends with READY.');
  assert.equal(existsSync(ackPacket),false,'B5: 2-call inline READY cleans up .craft-guide-packet.md');

  // Same 2-call flow in hookless --no-guard mode.
  const ngAckDir=join(dir,'fast-ack-noguard');mkdirSync(ngAckDir,{recursive:true});
  const ngAckState=join(ngAckDir,'.craft-guide.json');
  const ngB=spawnSync(process.execPath,[script,'begin','--state',ngAckState,'--query','chess club landing','--no-guard'],{encoding:'utf8'});
  assert.equal(ngB.status,0,ngB.stderr);
  const ngRec=readFullOut(ngAckState,ngB.stdout).match(/Receipt: ([0-9a-f-]+)/)?.[1];
  assert.ok(ngRec,'--no-guard base packet has receipt');
  const ngD=spawnSync(process.execPath,[script,'decide','--state',ngAckState,'--ack-base',ngRec,'--json',JSON.stringify(ackPlan),'--no-guard'],{encoding:'utf8'});
  assert.equal(ngD.status,0,ngD.stderr);
  assert.equal(JSON.parse(readFileSync(ngAckState,'utf8')).phase,'ready','B5: --no-guard begin -> decide --ack-base reaches READY in 2 calls');
  assert.match(ngD.stdout,/READY\./);

  // Same 2-call flow with --packet-file (or >28 KB single-page detail packet): still READY in 2 calls with detail written to packet file.
  const pfAckDir=join(dir,'fast-ack-pf');mkdirSync(pfAckDir,{recursive:true});
  const pfAckState=join(pfAckDir,'.craft-guide.json');
  const pfAckPacket=packetFilePath(pfAckState);
  const pfB=run('begin','--state',pfAckState,'--packet-file');
  assert.equal(pfB.status,0,pfB.stderr);
  const pfRec=readFileSync(pfAckPacket,'utf8').match(/Receipt: ([0-9a-f-]+)/)?.[1];
  assert.ok(pfRec);
  const pfD=run('decide','--state',pfAckState,'--ack-base',pfRec,'--json',JSON.stringify(ackPlan));
  assert.equal(pfD.status,0,pfD.stderr);
  assert.equal(JSON.parse(readFileSync(pfAckState,'utf8')).phase,'ready','B5: --packet-file begin -> decide --ack-base reaches READY in 2 calls');
  assert.match(pfD.stdout,/READY\./);
  assert.ok(Buffer.byteLength(pfD.stdout,'utf8')<=1800,'--packet-file 2-call READY emits compact stdout card');
  assert.ok(readFileSync(pfAckPacket,'utf8').includes('Editorial Landing'),'--packet-file 2-call READY writes full detail packet to .craft-guide-packet.md');
  // B7(2): status on READY state after file-delivered detail packet MUST NOT delete .craft-guide-packet.md.
  const pfStatus1=run('status','--state',pfAckState);
  assert.equal(pfStatus1.status,0,pfStatus1.stderr);
  assert.equal(existsSync(pfAckPacket),true,'B7: status on READY preserves delivered detail .craft-guide-packet.md');
  assert.ok(readFileSync(pfAckPacket,'utf8').includes('Editorial Landing'),'B7: preserved .craft-guide-packet.md still holds full detail packet');
  const pfStatus2=run('status','--state',pfAckState);
  assert.equal(pfStatus2.status,0,pfStatus2.stderr);
  assert.equal(existsSync(pfAckPacket),true,'B7: repeated status keeps delivered detail .craft-guide-packet.md intact');

  // B7(1): If writing .craft-guide-packet.md fails during 2-call decide --ack-base, state MUST NOT commit phase='ready'.
  const failDir=join(dir,'fast-ack-write-fail');mkdirSync(failDir,{recursive:true});
  const failState=join(failDir,'.craft-guide.json');
  const failPacket=packetFilePath(failState);
  const failVictim=join(failDir,'victim.md');writeFileSync(failVictim,'intact\n');
  const failB=run('begin','--state',failState,'--packet-file');
  assert.equal(failB.status,0,failB.stderr);
  const failRec=readFileSync(failPacket,'utf8').match(/Receipt: ([0-9a-f-]+)/)?.[1];
  assert.ok(failRec);
  rmSync(failPacket);
  symlinkSync(failVictim,failPacket);
  const failD=run('decide','--state',failState,'--ack-base',failRec,'--json',JSON.stringify(ackPlan));
  assert.equal(failD.status,2,'B7: decide --ack-base fails closed with exit 2 when packet file write fails');
  assert.match(failD.stderr,/symlink/i);
  assert.equal(readFileSync(failVictim,'utf8'),'intact\n','B7: symlink target untouched');
  const afterFailState=JSON.parse(readFileSync(failState,'utf8'));
  assert.equal(afterFailState.phase,'reading','B7: state remains in reading (never premature ready) after packet write failure');
  assert.throws(()=>requireReady(failState),/incomplete/,'B7: requireReady rejects failed 2-call decide');
 }

 // 2) cancel automatically removes .craft-guide-packet.md and rejects --packet-file.
 const cancelDir=join(dir,'packet-cancel');mkdirSync(cancelDir,{recursive:true});
 const cancelState=join(cancelDir,'.craft-guide.json');
 const cancelPacket=packetFilePath(cancelState);
 pr=run('begin','--state',cancelState);assert.equal(pr.status,0,pr.stderr);
 assert.equal(existsSync(cancelPacket),true,'packet file exists before cancel');
 assert.equal(run('cancel','--state',cancelState,'--reason','bad','--packet-file').status,2,'cancel rejects --packet-file');
 pr=run('cancel','--state',cancelState,'--reason','Packet cleanup test');
 assert.equal(pr.status,0,pr.stderr);
 assert.equal(existsSync(cancelPacket),false,'cancel automatically removes .craft-guide-packet.md');

 // 3) --packet-file explicit alias: persists packetMode: 'packet-file', stdout <= 1.8 KB even on small choose, Receipt ONLY in file.
 const pfDir=join(dir,'packet-compact');mkdirSync(pfDir,{recursive:true});
 const pfState=join(pfDir,'.craft-guide.json');
 const pfPacket=packetFilePath(pfState);
 pr=run('begin','--state',pfState,'--packet-file');
 assert.equal(pr.status,0,pr.stderr);
 assert.equal(JSON.parse(readFileSync(pfState,'utf8')).packetMode,'packet-file','--packet-file persists packetMode: packet-file');
 assert.ok(Buffer.byteLength(pr.stdout,'utf8')<=1800,`begin --packet-file stdout stays <= 1800 B (got ${Buffer.byteLength(pr.stdout,'utf8')})`);
 assert.ok(pr.stdout.includes(pfPacket),'begin --packet-file stdout prints absolute packet path');
 assert.ok(!pr.stdout.includes('Receipt:'),'begin --packet-file stdout hides Receipt:');
 assert.match(pr.stdout,/^Next: .*--packet-file/m,'begin --packet-file Next propagates --packet-file');
 assert.equal(existsSync(pfPacket),true,'begin --packet-file writes .craft-guide-packet.md');
 assert.ok(readFileSync(pfPacket,'utf8').includes(readFileSync(join(skillRoot,'references/charter-craft.md'),'utf8')),'begin --packet-file writes complete base packet');
 // Step WITHOUT repeating --packet-file to verify persisted packetMode keeps compact card mode!
 const pfChooseOut=finishPackets(pfState,pr.stdout);
 assert.ok(Buffer.byteLength(pfChooseOut,'utf8')<=1800,`persisted packetMode keeps choose stdout <= 1800 B even without repeating --packet-file (got ${Buffer.byteLength(pfChooseOut,'utf8')})`);
 assert.match(pfChooseOut,/BASE COMPLETE/,'choose compact header announces BASE COMPLETE');
 assert.ok(readFileSync(pfPacket,'utf8').includes('Directions (all available'),'choose packet writes full directions & route prompt');
 pr=run('decide','--state',pfState,'--json',JSON.stringify(quickPlan));
 assert.equal(pr.status,0,pr.stderr);
 assert.ok(Buffer.byteLength(pr.stdout,'utf8')<=1800,`persisted packetMode keeps decide stdout <= 1800 B (got ${Buffer.byteLength(pr.stdout,'utf8')})`);
 assert.ok(readFileSync(pfPacket,'utf8').includes('library/design-systems/stripe/DESIGN.md'),'decide writes full detail packet');
 let pfOut=pr.stdout, pfStepCount=0;
 while(true){
  const full=readFullOut(pfState,pfOut);
  const m=full.match(/Receipt: ([0-9a-f-]+)/);
  if(!m)break;
  pfStepCount++;
  const nr=run('next','--state',pfState,'--receipt',m[1]);
  assert.equal(nr.status,0,nr.stderr);
  assert.ok(Buffer.byteLength(nr.stdout,'utf8')<2500,`next step ${pfStepCount} stdout stays compact (${Buffer.byteLength(nr.stdout,'utf8')} B)`);
  pfOut=nr.stdout;
 }
 assert.ok(pfStepCount>=1,'--packet-file stepped through detail packets via receipts');
 assert.match(pfOut,/READY\./,'--packet-file flow reaches READY');
 assert.equal(requireReady(pfState).phase,'ready','--packet-file state passes requireReady');
 assert.equal(existsSync(pfPacket),false,'--packet-file cleans up .craft-guide-packet.md on READY');

 // 4) catalog, entry, and read with --state, --packet-file, AND stateless oversized reads (>7.5 KB) writing managed temp packet files.
 const auxDir=join(dir,'packet-aux');mkdirSync(auxDir,{recursive:true});
 const auxState=join(auxDir,'.craft-guide.json');
 const auxPacket=packetFilePath(auxState);
 pr=run('entry','--id','emil-design-eng','--state',auxState);
 assert.equal(pr.status,0,pr.stderr);
 assert.equal(existsSync(auxPacket),true,'entry --state (>7.5 KB) writes .craft-guide-packet.md');
 assert.ok(Buffer.byteLength(pr.stdout,'utf8')<=1800,'entry --state (>7.5 KB) emits compact stdout <= 1800 B');
 assert.ok(readFileSync(auxPacket,'utf8').includes('## Review Checklist'),'entry --state packet contains full emil-design-eng');
 pr=run('read','--path','skills/taste-skill/sections/','--pick','01,02,05,15','--state',auxState,'--packet-file');
 assert.equal(pr.status,0,pr.stderr);
 assert.ok(Buffer.byteLength(pr.stdout,'utf8')<=1800,'read --pick --state --packet-file stdout <= 1800 B');
 assert.ok(readFileSync(auxPacket,'utf8').includes('=== skills/taste-skill/sections/05-'),'read --pick --packet-file writes full sections');
 pr=run('catalog','--query','saas landing','--state',auxState,'--packet-file');
 assert.equal(pr.status,0,pr.stderr);
 assert.ok(Buffer.byteLength(pr.stdout,'utf8')<=1800,'catalog --state --packet-file stdout <= 1800 B');
 assert.ok(readFileSync(auxPacket,'utf8').includes('saas-landing'),'catalog --packet-file writes full catalog output');
 assert.equal(run('read','--path','references/inspection.md','--packet-file').status,2,'--packet-file without --state is rejected');

 // Stateless oversized entry & read WITHOUT --state: stdout <= 1800 B (< 8 KB) and full body written to join(tmpdir(), 'craft-guide-packets').
 const managedDir=statelessPacketDirectory();
 for(const [label,cmdArgs,expectedNeedle] of [
  ['entry emil-design-eng',['entry','--id','emil-design-eng'],'## Review Checklist'],
  ['read references/inspection.md',['read','--path','references/inspection.md'],'--resolutions'],
  ['read taste-skill --pick all',['read','--path','skills/taste-skill/sections/','--pick','all'],'=== skills/taste-skill/sections/15-'],
 ]){
  const sr=run(...cmdArgs);
  assert.equal(sr.status,0,`${label}: ${sr.stderr}`);
  assert.ok(Buffer.byteLength(sr.stdout,'utf8')<=1800,`${label} stateless stdout stays <= 1800 B (got ${Buffer.byteLength(sr.stdout,'utf8')} B)`);
  const pm=sr.stdout.match(/^Packet file: (.+?) \(\d+ bytes\)$/m);
  assert.ok(pm,`${label} prints managed Packet file path`);
  assert.ok(pm[1].startsWith(managedDir),`${label} writes into ${managedDir} (got ${pm[1]})`);
  assert.equal(existsSync(pm[1]),true,`${label} managed packet file exists`);
  if(process.platform!=='win32'){
   assert.equal(statSync(pm[1]).mode&0o777,0o600,`${label} managed packet file has mode 0o600`);
  }
  assert.ok(readFileSync(pm[1],'utf8').includes(expectedNeedle),`${label} managed packet file contains full body`);
 }
 // Stateless with --inline still returns full inline stdout.
 const inlineStatelessRef=run('read','--path','references/inspection.md','--inline');
 assert.equal(inlineStatelessRef.status,0,inlineStatelessRef.stderr);
 assert.ok(inlineStatelessRef.stdout.startsWith('LIBRARY references/inspection.md 1/')&&inlineStatelessRef.stdout.includes('--resolutions'),'stateless read --inline returns full inline body');

 // 5) Symlink refusal when writing .craft-guide-packet.md.
 const symDir=join(dir,'packet-symlink');mkdirSync(symDir,{recursive:true});
 const symVictim=join(symDir,'victim.md');writeFileSync(symVictim,'do-not-overwrite\n');
 symlinkSync(symVictim,join(symDir,PACKET_FILENAME));
 pr=run('begin','--state',join(symDir,'.craft-guide.json'));
 assert.equal(pr.status,2,'begin refuses to write .craft-guide-packet.md through a symlink');
 assert.match(pr.stderr,/symlink/i);
 assert.equal(readFileSync(symVictim,'utf8'),'do-not-overwrite\n','symlink target remains untouched');
}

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

// Conditional delivery of visual-concepts.md: omitted on direct non-editorial, included on generated/reference or editorial+generation:available.
const vcUsePlan={visualPath:'direct',reason:'Check conditional visual-concepts delivery',tools:{generation:{status:'unavailable',evidence:'No image generator tool available'},viewing:{status:'available',evidence:'shot.mjs'}},visualContract:{source:'project-brand',brandSource:'app.css'},use:['visual-concept','tokens']};
const vcUseExtra=validatePlan(vcUsePlan);
assert.ok(!vcUseExtra.includes('references/visual-concepts.md'),'direct path without editorial+generation omits visual-concepts.md');
const vcGenExtra=validatePlan({...vcUsePlan,visualPath:'generated',tools:{generation:{status:'available',evidence:'image-generator'},viewing:{status:'available',evidence:'read_file'}}});
assert.ok(vcGenExtra.includes('references/visual-concepts.md'),'visualPath:generated delivers visual-concepts.md in extra');
const vcRefExtra=validatePlan({...vcUsePlan,visualPath:'reference',tools:{generation:{status:'unavailable',evidence:'No generator available'},viewing:{status:'available',evidence:'read_file'}}});
assert.ok(vcRefExtra.includes('references/visual-concepts.md'),'visualPath:reference delivers visual-concepts.md in extra');
const vcEditorialGenExtra=validatePlan({...vcUsePlan,regime:'editorial',visualPath:'direct',tools:{generation:{status:'available',evidence:'image-generator'},viewing:{status:'available',evidence:'read_file'}}});
assert.ok(vcEditorialGenExtra.includes('references/visual-concepts.md'),'regime:editorial + generation:available delivers visual-concepts.md even with visualPath:direct');
const vcInstrumentGenExtra=validatePlan({...vcUsePlan,regime:'instrument',visualPath:'direct',tools:{generation:{status:'available',evidence:'image-generator'},viewing:{status:'available',evidence:'read_file'}}});
assert.ok(!vcInstrumentGenExtra.includes('references/visual-concepts.md'),'regime:instrument + direct omits visual-concepts.md');
const vcUseGuide=curriculum(vcGenExtra);
assert.ok(vcUseGuide.pages.slice(vcUseGuide.baseCount).some(p=>p.source.includes('visual-concepts.md')),'curriculum places conditional visual-concepts.md in detail packets');

// regime validation & backwards compatibility.
for(const validRegime of ['editorial','instrument','publication']){
 assert.doesNotThrow(()=>validatePlan({...vcUsePlan,regime:validRegime}),`regime:${validRegime} is accepted`);
}
for(const badRegime of ['banana','',123,true]){
 assert.throws(()=>validatePlan({...vcUsePlan,regime:badRegime}),/regime/,`invalid regime ${JSON.stringify(badRegime)} is rejected`);
}
assert.doesNotThrow(()=>validatePlan({...vcUsePlan}),'omitting regime remains backwards compatible');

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
assert.match(readFullOut(null,dsEntryOut.stdout),/Design System Skill/,'entry --id design-system returns design-system ENTRY.md');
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
assert.equal(top('chess club landing')[0],'editorial-landing','editorial-landing ranks #1 for chess club landing');
assert.equal(top('editorial landing')[0],'editorial-landing','editorial-landing ranks #1 for editorial landing');
assert.equal(top('studio website')[0],'editorial-landing','editorial-landing ranks #1 for studio website');
assert.equal(top('club landing')[0],'editorial-landing','editorial-landing ranks #1 for club landing');
assert.equal(top('шахматный клуб лендинг')[0],'editorial-landing','Russian club landing query ranks editorial-landing #1');
assert.equal(top('react tailwind landing')[0],'taste-skill','explicit React/Tailwind query still resolves to taste-skill #1');
assert.ok(top('кофейня лендинг',3).includes('editorial-landing') && top('кофейня лендинг',4).includes('saas-landing') && top('кофейня лендинг',6).includes('starbucks'),'partial matches still surface');
// entry --id <direction> returns the targeted directions.md section cleanly instead of exit 2.
for(const dirId of ['nocturnal-tactile','chromatic-swiss']){
 const dirEntry=run('entry','--id',dirId);
 assert.equal(dirEntry.status,0,`entry --id ${dirId} exits 0: ${dirEntry.stderr}`);
 const dirEntryText=readFullOut(null,dirEntry.stdout);
 assert.match(dirEntryText,new RegExp(`library/directions\\.md#${dirId} 1/`),`entry --id ${dirId} returns library/directions.md#${dirId} header`);
 assert.match(dirEntryText,/\*\*Mood:\*\*/,'direction entry contains Mood');
 assert.match(dirEntryText,/\*\*References:\*\*/,'direction entry contains cultural References');
 assert.ok(!dirEntryText.includes(':root {'),'direction entry has no hardcoded :root CSS');
}
assert.equal(run('entry','--id','nonexistent-direction-id').status,2,'unknown entry --id still exits 2');
// --no-guard works in any argument position (leading, middle, trailing) + hookless status checks.
{
 const ngDir=join(dir,'no-guard-positions');mkdirSync(ngDir,{recursive:true});
 const ngState=join(ngDir,'.craft-guide.json');
 const ngMissing=spawnSync(process.execPath,[script,'status','--state',join(ngDir,'missing.json'),'--no-guard'],{encoding:'utf8'});
 assert.equal(ngMissing.status,2,'status --no-guard on missing state exits 2 cleanly');
 assert.match(ngMissing.stderr,/State file not found/,'missing status gives clear ENOENT hint');
 const ngBegin=spawnSync(process.execPath,[script,'begin','--state',ngState,'--no-guard'],{encoding:'utf8'});
 assert.equal(ngBegin.status,0,`trailing --no-guard on begin succeeds: ${ngBegin.stderr}`);
 const ngSt1=spawnSync(process.execPath,[script,'--no-guard','status','--state',ngState],{encoding:'utf8'});
 assert.equal(ngSt1.status,0,`leading --no-guard on status succeeds: ${ngSt1.stderr}`);
 const ngSt2=spawnSync(process.execPath,[script,'status','--state',ngState,'--no-guard'],{encoding:'utf8'});
 assert.equal(ngSt2.status,0,`trailing --no-guard on status succeeds: ${ngSt2.stderr}`);
 const ngDirEntry=spawnSync(process.execPath,[script,'entry','--id','nocturnal-tactile','--no-guard'],{encoding:'utf8'});
 assert.equal(ngDirEntry.status,0,`trailing --no-guard on entry --id direction succeeds: ${ngDirEntry.stderr}`);
 const ngCancel=spawnSync(process.execPath,[script,'cancel','--state',ngState,'--reason','done','--no-guard'],{encoding:'utf8'});
 assert.equal(ngCancel.status,0,`trailing --no-guard on cancel succeeds: ${ngCancel.stderr}`);
}
// Package 1 content & art-direction checks on charter.md, directions.md, brief.md.
{
 const charterTxt=readFileSync(join(skillRoot,'references/charter.md'),'utf8');
 assert.ok(!/Domain-Cliché Rejection/i.test(charterTxt),'charter.md removes forced Domain-Cliché Rejection');
 assert.match(charterTxt,/Subject Truth/i,'charter.md frames Pass 2 around Subject Truth');
 assert.match(charterTxt,/Client draft/i,'charter.md defines Client draft policy');
 assert.match(charterTxt,/Autonomous concept demo/i,'charter.md defines Autonomous concept demo policy');
 assert.match(charterTxt,/crude.*SVG|hand-coded SVG/i,'charter.md bans crude SVG stand-ins for physical/spatial subjects');
 const dirsTxt=readFileSync(join(skillRoot,'library/directions.md'),'utf8');
 for(const ref of ['A24','Aesop','Cereal','Leica','Pentagram','Müller-Brockmann']){
  assert.ok(dirsTxt.includes(ref),`directions.md restores cultural reference ${ref}`);
 }
 assert.ok(!dirsTxt.includes(':root {'),'directions.md contains no hardcoded :root CSS blocks');
 const chromaticSec=dirsTxt.slice(dirsTxt.indexOf('(id: chromatic-swiss)'),dirsTxt.indexOf('###',dirsTxt.indexOf('(id: chromatic-swiss)')+1));
 assert.ok(!/for clubs/i.test(chromaticSec),'chromatic-swiss no longer pitches itself "for clubs"');
 const briefTxt=readFileSync(join(skillRoot,'references/brief.md'),'utf8');
 assert.ok(briefTxt.includes('Client draft')&&briefTxt.includes('Autonomous concept demo'),'brief.md supports interactive content policy selection');
}
r=run('catalog','--query','кофейня лендинг');assert.equal(r.status,0,r.stderr);const ruCatText=readFullOut(null,r.stdout);assert.match(ruCatText,/coffee\/cafe \+ landing/);assert.ok(ruCatText.includes(script+' entry --id ID'),'printed follow-up commands are absolute');
for(const args of [[],['--query','   '],['--query','для страницы']])assert.equal(run('catalog',...args).status,2,'no searchable query is an explicit error');
r=run('catalog','--query','фотограф');assert.equal(r.status,2);assert.match(r.stderr,/unmapped: фотограф/,'unmapped words are reported, not guessed');
assert.deepEqual(searchCatalog('презентация слайды').unknown,['презентация','слайды'],'out-of-scope deck/slides words remain unmapped');
assert.ok(!searchCatalog('browser automation').rows.some(row=>row.id==='agent-browser'),'non-design utilities excluded by default');
assert.ok(!searchCatalog('palette').rows.some(row=>row.summary.startsWith('Templated palette')),'templated palette stubs excluded by default');
// Library resources: complete pages, batch --pick, and listings, never outside library/.
r=run('read','--path','skills/taste-skill/');assert.equal(r.status,0,r.stderr);assert.match(r.stdout,/skills\/taste-skill\/sections\/05-4-design-engineering/);
const tasteSec05='skills/taste-skill/sections/05-4-design-engineering-directives-bias-correction.md';
assert.equal(libraryResource(tasteSec05).pages.join(''),readFileSync(join(skillRoot,'library',tasteSec05),'utf8'),'taste-skill section 05 reassembles verbatim');
assert.equal(libraryResource(tasteSec05).pages.length,1,'taste-skill section 05 fits in 1 page at PAGE_BYTES=64000');
const starbucksTarget='design-systems/starbucks/DESIGN.md';
const starbucksResource=libraryResource(starbucksTarget);
assert.equal(starbucksResource.pages.length,1,'starbucks/DESIGN.md fits in 1 page at PAGE_BYTES=64000');
assert.equal(starbucksResource.pages.join(''),readFileSync(join(skillRoot,'library',starbucksTarget),'utf8'),'starbucks/DESIGN.md reassembles verbatim');
r=run('read','--path','library/'+starbucksTarget,'--page','1');assert.equal(r.status,0,r.stderr);assert.ok(readFullOut(null,r.stdout).startsWith(`LIBRARY ${starbucksTarget} 1/1\n`),'library/ prefix accepted');
assert.equal(run('read','--path',starbucksTarget,'--page','2').status,2,'out-of-range page rejected');
// Synthetic multi-page library file (> PAGE_BYTES=64000) verifies pagination boundary splitting.
{
 const multiRoot=join(dir,'multi-page-lib');
 mkdirSync(join(multiRoot,'skills/big'),{recursive:true});
 const bigBody=('Section line for multi-page split test.\n').repeat(2000);
 assert.ok(Buffer.byteLength(bigBody,'utf8')>PAGE_BYTES,'synthetic fixture exceeds PAGE_BYTES');
 writeFileSync(join(multiRoot,'skills/big/ENTRY.md'),bigBody);
 const multiRes=libraryResource('skills/big/ENTRY.md',{root:multiRoot});
 assert.ok(multiRes.pages.length>1,'synthetic >64 KB file spans >1 page');
 assert.equal(multiRes.pages.join(''),bigBody,'multi-page fixture reassembles verbatim');
}

// Batch read --pick on skills/<id>/sections/ and library/skills/<id>/sections/ in a single call.
r=run('read','--path','skills/taste-skill/sections/','--pick','01,02');
assert.equal(r.status,0,r.stderr);
const pick0102=readFullOut(null,r.stdout);
assert.ok(pick0102.startsWith('LIBRARY skills/taste-skill/sections/ [pick=01,02] 1/1\n'),'read --pick 01,02 returns 1/1 in a single call');
assert.match(pick0102,/=== skills\/taste-skill\/sections\/01-/,'batch read includes section 01');
assert.match(pick0102,/=== skills\/taste-skill\/sections\/02-/,'batch read includes section 02');
assert.ok(!pick0102.includes('=== skills/taste-skill/sections/05-'),'batch read excludes unpicked section 05');
r=run('read','--path','library/skills/taste-skill/sections/','--pick','01,02,05,15');
assert.equal(r.status,0,r.stderr);
assert.ok(Buffer.byteLength(r.stdout,'utf8')<=1800,'oversized read --pick emits compact stdout <= 1800 B');
const pick4=readFullOut(null,r.stdout);
assert.ok(pick4.startsWith('LIBRARY skills/taste-skill/sections/ [pick=01,02,05,15] 1/1\n'),'read --pick with library/ prefix returns 4 sections in 1 call');
for(const pfx of ['01-','02-','05-','15-'])assert.ok(pick4.includes(`=== skills/taste-skill/sections/${pfx}`),`batch read includes ${pfx}`);
assert.equal(run('read','--path','skills/taste-skill/sections/','--pick','99').status,2,'unknown section prefix rejected');
assert.equal(run('read','--path','skills/taste-skill/sections/','--pick','../ENTRY.md').status,2,'path traversal in --pick rejected');
assert.equal(run('read','--path','skills/taste-skill/ENTRY.md','--pick','01').status,2,'--pick on non-directory rejected');

// emil-design-eng is whole (no sections/), taste-skill exposes core_sections + overlay.
assert.equal(existsSync(join(skillRoot,'library/skills/emil-design-eng/sections')),false,'emil-design-eng sections/ removed after merge');
const emilEntry=readFileSync(join(skillRoot,'library/skills/emil-design-eng/ENTRY.md'),'utf8');
assert.ok(Buffer.byteLength(emilEntry)>25000&&emilEntry.includes('## Review Checklist'),'emil-design-eng ENTRY.md is complete and merged');
r=run('entry','--id','emil-design-eng');assert.equal(r.status,0,r.stderr);assert.ok(!/split index/.test(readFullOut(null,r.stdout)),'emil-design-eng is no longer a split index');
assert.deepEqual(parseCoreSections(readFileSync(join(skillRoot,'library/skills/taste-skill/ENTRY.md'),'utf8')),['01','02'],'parseCoreSections reads taste-skill core_sections');
r=run('entry','--id','taste-skill');const tasteEntryText=readFullOut(null,r.stdout);assert.match(tasteEntryText,/Craft-Design Precedence & Overrides/,'taste-skill ENTRY.md includes precedence overlay');assert.match(tasteEntryText,/auto-delivers core sections \(01, 02\)/,'entry --id taste-skill describes auto-delivered core sections');assert.ok(tasteEntryText.includes(script+' read --path skills/taste-skill/'));

// Synthetic small split skill (<= 32768 bytes) auto-delivers all sections.
{
 const synthRoot=join(dir,'synth-skill-root');
 mkdirSync(join(synthRoot,'library/skills/mini-split/sections'),{recursive:true});
 writeFileSync(join(synthRoot,'library/skills/mini-split/ENTRY.md'),'---\nname: mini-split\n---\n# Mini\n');
 writeFileSync(join(synthRoot,'library/skills/mini-split/sections/01-one.md'),'## One\nAlpha\n');
 writeFileSync(join(synthRoot,'library/skills/mini-split/sections/02-two.md'),'## Two\nBeta\n');
 const autoAll=sectionsForEntry({id:'mini-split',path:'library/skills/mini-split/ENTRY.md'},undefined,{root:synthRoot});
 assert.deepEqual(autoAll,['library/skills/mini-split/sections/01-one.md','library/skills/mini-split/sections/02-two.md'],'small split skill <=32KB auto-includes all sections');
}
// Reference docs via read --path references/<name>.md (guarded + --no-guard), strict containment & .md-only enforcement (B1).
for(const refPath of ['references/inspection.md','references/conventions.md','references/visual-concepts.md','references/charter.md','references/charter-craft.md']){
 const expectedRef=readFileSync(join(skillRoot,refPath),'utf8');
 assert.equal(libraryResource(refPath).pages.join(''),expectedRef,`${refPath} reassembles verbatim via libraryResource`);
}
r=run('read','--path','references/inspection.md');
assert.equal(r.status,0,r.stderr);
assert.ok(Buffer.byteLength(r.stdout,'utf8')<=1800,'guarded read references/inspection.md emits compact stdout <= 1800 B');
const guardedInspText=readFullOut(null,r.stdout);
assert.ok(guardedInspText.startsWith('LIBRARY references/inspection.md 1/'),'guarded read --path references/inspection.md succeeds');
assert.ok(guardedInspText.includes(readFileSync(join(skillRoot,'references/inspection.md'),'utf8').slice(0,200)),'guarded read returns references/inspection.md body');
const noGuardRef=spawnSync(process.execPath,[script,'--no-guard','read','--path','references/inspection.md'],{encoding:'utf8'});
assert.equal(noGuardRef.status,0,noGuardRef.stderr);
const noGuardInspText=readFullOut(null,noGuardRef.stdout);
assert.ok(noGuardInspText.startsWith('LIBRARY references/inspection.md 1/'),'--no-guard read --path references/inspection.md succeeds');
assert.ok(noGuardInspText.includes('--resolutions'),'--no-guard read returns references/inspection.md content');
for(const badRef of ['references/../SKILL.md','references/../../README.md','references/capabilities.json','references/missing.md','references/','references']){
 assert.throws(()=>libraryResource(badRef),Error,`libraryResource rejects ${badRef}`);
 assert.equal(run('read','--path',badRef).status,2,`CLI read rejects ${badRef} with exit 2`);
}
assert.equal(run('read','--path','references/inspection.md','--pick','01').status,2,'--pick is rejected for references/');
{
 const fakeRefs=join(dir,'refs-sandbox');mkdirSync(fakeRefs,{recursive:true});
 writeFileSync(join(fakeRefs,'ok.md'),'# OK\n');
 writeFileSync(join(dir,'ref-secret.md'),'# Secret\n');
 symlinkSync(join(dir,'ref-secret.md'),join(fakeRefs,'leak.md'));
 assert.equal(libraryResource('references/ok.md',{referencesRoot:fakeRefs}).pages.join(''),'# OK\n');
 assert.throws(()=>libraryResource('references/leak.md',{referencesRoot:fakeRefs}),/outside/,'symlinked reference file cannot escape references/');
}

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
assert.ok(customExtra.includes('library/directions.md#tech-utility'),'custom-spec with directions.md#id delivers targeted direction section');
const targetedDirBody=curriculum(customExtra).pages.slice(curriculum(customExtra).baseCount).map(p=>p.body).join('');
assert.match(targetedDirBody,/id:\s*tech-utility/,'targeted direction delivery includes requested section');
assert.ok(!targetedDirBody.includes('(id: brutalist-experimental)'),'targeted direction delivery omits unchosen directions');
const fullDirExtra=validatePlan({...plan,visualContract:{source:'custom-spec',palette:'oklch(0.98 0.005 90) canvas, oklch(0.2 0.01 90) ink, oklch(0.55 0.16 250) accent',tonalPlan:'All-light monochrome paper canvas with whitespace and typographic scale, single focal accent, no dark slabs',typography:'Golos Text + JetBrains Mono (Cyrillic + Latin)',inspiredBy:'directions.md'}});
assert.ok(fullDirExtra.includes('library/directions.md'),'custom-spec with bare directions.md delivers full directions.md');
const catRes=searchCatalog('fintech dashboard');
assert.ok(Array.isArray(catRes.systems)&&catRes.systems.length>=3,'searchCatalog returns systems');
assert.deepEqual(catRes.directions.map(d=>d.id).sort(),[...allDirectionIds].sort(),'searchCatalog returns ALL directions from catalog.tsv (not truncated to 2)');
const catOut=run('catalog','--query','fintech dashboard');
const catOutText=readFullOut(null,catOut.stdout);
assert.match(catOutText,/Design systems \(use in visualContract\.systemId\):/,'catalog --query prints Design systems section');
for(const dId of allDirectionIds)assert.ok(catOutText.includes(`direction ${dId} `),`catalog --query output includes direction ${dId}`);
assert.throws(()=>validatePlan({...plan,capabilities:{}}),/every/);
plan.capabilities.inspection.choice='use';
plan.capabilities.library.choice='use';plan.entryId='dashboard';
assert.throws(()=>validatePlan({...plan,entryId:'../../outside'}),/catalog/);
const dashPlanExtra=validatePlan(plan);
assert.equal(dashPlanExtra[dashPlanExtra.indexOf('library/skills/dashboard/ENTRY.md')+1],'library/craft/anti-ai-slop.md','dashboard delivers anti-ai-slop.md first in lean coreCraft');
assert.ok(!dashPlanExtra.includes('library/craft/composition.md'),'dashboard keeps deep composition.md on demand instead of auto-bloating');
assert.ok(!dashPlanExtra.includes('library/craft/typography-hierarchy-editorial.md'),'dashboard plan excludes editorial hierarchy');
assert.ok(dashPlanExtra.includes('library/craft/state-coverage.md'));
assert.ok(dashPlanExtra.includes('library/craft/accessibility-baseline.md'));
const dsPlanExtra=validatePlan({...plan,entryId:'design-system'});
assert.equal(dsPlanExtra[dsPlanExtra.indexOf('library/skills/design-system/ENTRY.md')+1],'library/craft/anti-ai-slop.md','design-system delivers anti-ai-slop.md first in coreCraft');
assert.ok(dsPlanExtra.includes('library/craft/composition.md'),'design-system still loads its explicitly required composition.md');
assert.ok(dsPlanExtra.includes('library/craft/state-coverage.md'),'design-system includes state-coverage.md');
assert.ok(dsPlanExtra.includes('library/craft/animation-discipline.md'),'design-system includes opt-in animation-discipline.md');
assert.ok(dsPlanExtra.includes('library/craft/accessibility-baseline.md'),'design-system includes accessibility-baseline.md');
for(const interactiveId of ['web-prototype','mobile-app']){
 assert.ok(validatePlan({...plan,entryId:interactiveId}).includes('library/craft/animation-discipline.md'),`${interactiveId} includes opt-in animation-discipline.md`);
}
for(const staticId of ['invoice','poster-hero']){
 assert.ok(!validatePlan({...plan,entryId:staticId}).includes('library/craft/animation-discipline.md'),`${staticId} keeps animation-discipline.md opt-in`);
}
const saasPlanExtra=validatePlan({...plan,regime:'editorial',entryId:'saas-landing'});
assert.equal(saasPlanExtra[saasPlanExtra.indexOf('library/skills/saas-landing/ENTRY.md')+1],'library/craft/anti-ai-slop.md','saas-landing delivers anti-ai-slop.md first in lean coreCraft');
assert.ok(!saasPlanExtra.includes('library/craft/laws-of-ux.md'),'editorial landing saas-landing keeps laws-of-ux.md on demand');
assert.ok(!saasPlanExtra.includes('library/craft/typography-hierarchy-editorial.md'),'editorial landing saas-landing does NOT load typography-hierarchy-editorial.md');
assert.ok(!saasPlanExtra.includes('references/conventions.md'),'adapted saas-landing omits legacy conventions.md');
assert.ok(!saasPlanExtra.includes('references/inspection.md'),'normal inspection capability omits inspection.md');
const pubLandingExtra=validatePlan({...plan,regime:'publication',entryId:'saas-landing'});
assert.ok(pubLandingExtra.includes('library/craft/typography-hierarchy-editorial.md')&&!pubLandingExtra.includes('library/craft/typography-hierarchy.md'),'regime:publication loads typography-hierarchy-editorial.md');
for(const pubId of ['blog-post','docs-page','clinical-case-report','pm-spec','eng-runbook','meeting-notes','data-report','finance-report','release-notes-one-pager','writing-guidelines']){
 const pubEx=validatePlan({...plan,entryId:pubId});
 assert.ok(pubEx.includes('library/craft/typography-hierarchy-editorial.md')&&!pubEx.includes('library/craft/typography-hierarchy.md'),`publication reading skill ${pubId} loads typography-hierarchy-editorial.md`);
}
const blogPlanExtra=validatePlan({...plan,entryId:'blog-post'});
assert.ok(blogPlanExtra.includes('references/conventions.md'),'legacy template referencing active DESIGN.md conditionally loads conventions.md');
assert.ok(blogPlanExtra.includes('library/craft/typography-hierarchy-editorial.md')&&!blogPlanExtra.includes('library/craft/typography-hierarchy.md'),'blog-post deduplicates typography-hierarchy.md');

// taste-skill auto-delivery of core_sections ([01, 02]) + entrySections overrides + full editorial packet budget (<= 4 packets).
const tasteDefaultExtra=validatePlan({...plan,regime:'editorial',entryId:'taste-skill'});
assert.ok(tasteDefaultExtra.includes('library/skills/taste-skill/ENTRY.md'));
for(const pfx of ['01-','02-']){
 assert.ok(tasteDefaultExtra.some(p=>p.startsWith(`library/skills/taste-skill/sections/${pfx}`)),`taste-skill without entrySections auto-delivers core section ${pfx}`);
}
assert.ok(!tasteDefaultExtra.some(p=>p.startsWith('library/skills/taste-skill/sections/05-')),'taste-skill default core_sections omits non-core section 05');
assert.ok(!tasteDefaultExtra.some(p=>p.startsWith('library/skills/taste-skill/sections/10-')),'taste-skill default core_sections omits non-core section 10');
assert.ok(!tasteDefaultExtra.some(p=>p.startsWith('library/skills/taste-skill/sections/12-')),'taste-skill default core_sections omits non-core section 12');
assert.ok(!tasteDefaultExtra.includes('library/craft/typography-hierarchy-editorial.md'),'editorial taste-skill does not load publication hierarchy');
assert.ok(!tasteDefaultExtra.includes('references/conventions.md'),'taste-skill omits legacy conventions.md');
const tasteCustomSecs=validatePlan({...plan,regime:'editorial',entryId:'taste-skill',entrySections:['01','12']});
assert.ok(tasteCustomSecs.some(p=>p.startsWith('library/skills/taste-skill/sections/01-')),'entrySections:[01,12] delivers section 01');
assert.ok(tasteCustomSecs.some(p=>p.startsWith('library/skills/taste-skill/sections/12-')),'entrySections:[01,12] delivers section 12');
assert.ok(!tasteCustomSecs.some(p=>p.startsWith('library/skills/taste-skill/sections/05-')),'entrySections:[01,12] omits section 05');
assert.equal(validatePlan({...plan,entryId:'taste-skill',entrySections:'all'}).filter(p=>p.startsWith('library/skills/taste-skill/sections/')).length,18,'entrySections:all delivers all 18 taste-skill sections');
assert.throws(()=>validatePlan({...plan,entryId:'taste-skill',entrySections:['99']}),/Unknown section/,'unknown entrySections prefix rejected');
assert.throws(()=>validatePlan({...plan,entryId:'taste-skill',entrySections:[]}),/entrySections/,'empty entrySections array rejected');
assert.throws(()=>validatePlan({...plan,entryId:'taste-skill',entrySections:'banana'}),/entrySections/,'invalid entrySections string rejected');
// C3: Non-split entries (editorial-landing, saas-landing) emit a unified soft warning for ALL entrySections values (["01","02"], "core", "all") and exit 0.
{
 for(const val of [['01','02'],'core','all']){
  const warnList=[];
  const nonSplitExtra=validatePlan({...plan,entryId:'editorial-landing',entrySections:val},{warnings:warnList});
  assert.ok(nonSplitExtra.includes('library/skills/editorial-landing/ENTRY.md'),`non-split editorial-landing succeeds with entrySections=${JSON.stringify(val)}`);
  assert.equal(warnList.length,1,`C3: non-split entrySections=${JSON.stringify(val)} records 1 soft warning`);
  assert.match(warnList[0],/entrySections ignored.*editorial-landing/);
 }
 for(const val of [['01','02'],'core','all']){
  const nsState=join(dir,`non-split-sec-${typeof val==='string'?val:'arr'}.json`);
  r=run('begin','--state',nsState);assert.equal(r.status,0,r.stderr);
  finishPackets(nsState,r.stdout);
  const nsDec=run('decide','--state',nsState,'--json',JSON.stringify({...quickPlan,entryId:'editorial-landing',entrySections:val}));
  assert.equal(nsDec.status,0,`C3: decide with entrySections=${JSON.stringify(val)} on non-split skill exits 0: ${nsDec.stderr}`);
  assert.match(nsDec.stderr,/guide note: entrySections ignored/,`C3: decide prints soft guide note to stderr for entrySections=${JSON.stringify(val)}`);
 }
}

// End-to-end editorial run with taste-skill: regime saved, overlay + core sections delivered, total packets <= 4!
const edState=join(dir,'editorial-taste-state.json');
r=run('begin','--state',edState,'--query','editorial landing');assert.equal(r.status,0,r.stderr);
const edChoose=readFullOut(edState,finishPackets(edState,r.stdout));
for(const dId of allDirectionIds)assert.ok(edChoose.includes(`direction ${dId} `),`editorial choose shows all directions including ${dId}`);
const edPlan={
 regime:'editorial',
 visualPath:'generated',
 reason:'Editorial venue showcase with bespoke cohesive photo series',
 tools:{generation:{status:'available',evidence:'image-generator tool available'},viewing:{status:'available',evidence:'read_file image viewer'}},
 visualContract:{source:'custom-spec',palette:'Walnut #12100E, bottle-green baize #10221B, archival paper #EAE3D2, brushed brass #C69A52',tonalPlan:'Nocturnal dark hero and board chapter, warm paper photo-essay chapter, evening closing',typography:'Cormorant Garamond + Plus Jakarta Sans + JetBrains Mono (Latin + Cyrillic)',inspiredBy:'directions.md#dark-precision'},
 entryId:'taste-skill',
 use:['library','tokens','inspection','preview'],
};
r=run('decide','--state',edState,'--json',JSON.stringify(edPlan));assert.equal(r.status,0,r.stderr);
let edCollected=r.stdout;
const edDone=finishPackets(edState,r.stdout);
edCollected+='\n'+edDone;
// Also read full delivered text from curriculum to verify overlay & core sections verbatim.
const edSaved=JSON.parse(readFileSync(edState,'utf8'));
assert.equal(edSaved.plan.regime,'editorial','decide persists state.plan.regime');
const edGuide=curriculum(edSaved.extra);
assert.ok(edGuide.baseCount>=1&&edGuide.baseCount<=2,`begin base packets (${edGuide.baseCount}) stay in 1-2`);
assert.ok(edGuide.pages.length<=4,`typical full editorial run with taste-skill fits in <= 4 packets (got ${edGuide.pages.length})`);
assert.equal(edSaved.acknowledged,edGuide.pages.length,'editorial run acknowledged every packet');
assert.match(edDone,/READY\./,'editorial taste-skill run reaches READY');
assert.match(edDone,/sections: 01, 02/,'READY names auto-delivered taste-skill core sections');
assert.match(edDone,/read --path skills\/taste-skill\/sections\/ --pick/,'READY shows batch --pick hint');
const edDetailText=edGuide.pages.slice(edGuide.baseCount).map(p=>p.body).join('\n');
assert.match(edDetailText,/Craft-Design Precedence & Overrides/,'delivered taste-skill ENTRY.md contains precedence overlay');
assert.match(edDetailText,/0\. BRIEF INFERENCE/,'delivered taste-skill contains section 01');
assert.match(edDetailText,/1\. THE THREE DIALS/,'delivered taste-skill contains section 02');
assert.ok(!edSaved.extra.includes('references/inspection.md'),'editorial run excludes inspection.md noise');
assert.ok(!edSaved.extra.includes('references/conventions.md'),'editorial run excludes legacy conventions.md');
assert.ok(!edSaved.extra.includes('library/craft/typography-hierarchy-editorial.md'),'editorial landing run excludes publication hierarchy');
assert.ok(edSaved.extra.includes('library/craft/composition.md'),'editorial landing auto-loads composition.md for spatial craft');
// Regression: directions.md#<id> extraction delivers the FULL section body (not just the ### heading line),
// including when inspiredBy contrasts against a second direction.
const dirExtractExtra=validatePlan({...edPlan,visualContract:{...edPlan.visualContract,inspiredBy:'directions.md#tactile-architectural (contrasted against directions.md#nocturnal-tactile)'}});
assert.ok(dirExtractExtra.includes('library/directions.md#tactile-architectural'),'inspiredBy extracts primary direction id');
const dirExtractGuide=curriculum(dirExtractExtra);
const dirExtractBody=dirExtractGuide.pages.slice(dirExtractGuide.baseCount).map(p=>p.body).join('\n');
assert.match(dirExtractBody,/=== library\/directions\.md#tactile-architectural ===\n### [^\n]*`\(id: tactile-architectural\)`\n[\s\S]*\*\*Mood:\*\*/,'directions.md#tactile-architectural delivers full conceptual mood body');
assert.ok(!dirExtractBody.includes(':root {'),'directions.md does not ship hardcoded :root CSS token presets');
assert.ok(!dirExtractBody.includes('`(id: nocturnal-tactile)`'),'directions.md#tactile-architectural stops cleanly before next direction section');

// Directions in catalog.tsv match directions.md dynamically (compatible with Stream 3 adding new directions).
const catalogRows=readFileSync(join(skillRoot,'library/catalog.tsv'),'utf8').trim().split('\n').slice(1).map(l=>l.split('\t'));
const directionIds=catalogRows.filter(c=>c[0]==='direction').map(c=>c[1]);
const directionsDocIds=[...readFileSync(join(skillRoot,'library/directions.md'),'utf8').matchAll(/^### .+?`\(id:\s*([^)]+)\)`/gm)].map(m=>m[1].trim());
assert.deepEqual([...directionIds].sort(),[...directionsDocIds].sort(),'catalog.tsv indexes every direction defined in directions.md');
for(const baseDir of ['atmospheric-spatial','brutalist-experimental','chromatic-swiss','dark-precision','editorial-monocle','human-approachable','modern-minimal','tactile-architectural','tech-utility']){
 assert.ok(directionIds.includes(baseDir),`baseline direction ${baseDir} is indexed in catalog.tsv`);
}
const allSkillIds=catalogRows.filter(c=>c[0]==='skill').map(c=>c[1]);
const t0=Date.now();
for(const id of allSkillIds){
 const out=validatePlan({...plan,entryId:id});
 const craftOut=out.filter(p=>p.startsWith('library/craft/'));
 assert.equal(craftOut[0],'library/craft/anti-ai-slop.md',`${id} delivers anti-ai-slop.md first in lean coreCraft`);
 const hasStd=out.includes('library/craft/typography-hierarchy.md');
 const hasEd=out.includes('library/craft/typography-hierarchy-editorial.md');
 assert.ok(!(hasStd&&hasEd),`${id} never loads both typography-hierarchy and typography-hierarchy-editorial together`);
 if(id==='saas-landing')assert.ok(!hasEd,'saas-landing excludes publication typography-hierarchy-editorial');
 if(id==='blog-post')assert.ok(hasEd&&!hasStd,'blog-post uses publication typography-hierarchy-editorial');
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
let latest, latestRaw='';
const capture=console.log;console.log=value=>{latestRaw=String(value);latest=JSON.parse(latestRaw);};
const readDiskSummary=()=>JSON.parse(readFileSync(latest.report,'utf8'));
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
 assert.ok(Buffer.byteLength(latestRaw,'utf8')<=VERIFY_STDOUT_BUDGET_BYTES,'verify stdout <= 6500 B');
 assert.equal(calls.length,2,'render still runs when tokens fail');
 assert.equal(latest.counts.tokenWarnings,1);assert.equal(latest.counts.renderErrors,0);
 assert.equal(latest.topFindings[0].code,'literal');assert.ok(latest.topFindings[0].repair);assert.match(latest.repeatCommand,/--fit/);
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
 assert.equal(latest.passed,true);assert.equal(latest.technicalPassed,true);assert.equal(latest.reviewResolved,true);assert.equal(latest.clean,false);assert.equal(latest.status,'passed');assert.equal(latest.counts.unresolvedReviews,0);assert.equal(latest.acceptedReviewCount,2);assert.equal(readDiskSummary().acceptedReviews.length,2);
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
 assert.equal(latest.status,'passed');assert.ok(calls[1].includes('--full'),'ordinary pages capture the whole document');assert.match(latest.repeatCommand,/'--stage' 'full'/,'full-stage repeatCommand emits --stage full');assert.ok(!latest.repeatCommand.includes("'--full'"),'repeatCommand avoids redundant auto-injected --full');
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
 assert.equal(latest.deferredInCalibrateCount,2);
 assert.equal(readDiskSummary().deferredInCalibrate.length,2);
 assert.ok(!calls[1].includes('--full'),'calibrate captures first screen without --full');
 assert.match(latest.repeatCommand,/'--stage' 'calibrate'/,'calibrate repeatCommand retains --stage calibrate');
 assert.equal(verify([html,'--state',state,'--stage','calibrate'],evidence({tokenExit:1,tokenCodes:['literal']})),1,'literal remains blocking in calibrate');

 // Strips propagation and isolated subdirs in .craft-verification.
 assert.equal(verify([html,'--state',state,'--width','1440'],evidence({withStrips:true})),0);
 assert.equal(latest.frames[0].stripCount,1);
 assert.ok(existsSync(latest.frames[0].firstStrip));
 assert.equal(readDiskSummary().frames[0].strips.length,1);
 assert.ok(existsSync(readDiskSummary().frames[0].strips[0].screenshot));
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
