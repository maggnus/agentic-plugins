import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,writeFileSync,readFileSync,existsSync,mkdirSync,unlinkSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {guard,words,attemptsGuide} from '../hooks/guard.mjs';
import {skillRoot,curriculum,capabilities,main} from '../skills/craft-design/scripts/craft-guide.mjs';
// The registry doubles as the CLI's guard directory when a child runs with TMPDIR=dir.
const dir=mkdtempSync(join(tmpdir(),'craft-guard-test-')),data=join(dir,'craft-guide-guards-'+(process.getuid?.()??'user')),statePath=join(dir,'state.json');
const script=join(skillRoot,'scripts/craft-guide.mjs');
const guardScript=resolve(skillRoot,'../../hooks/guard.mjs');
const registryFor=session=>join(data,'guide-'+createHash('sha256').update(session).digest('hex')+'.json');
const event=command=>({session_id:'unit',cwd:dir,tool_name:'Bash',tool_input:{command}});
const options={root:skillRoot,data};
const blocked=result=>result.hookSpecificOutput?.permissionDecision==='deny';
try {
 assert.deepEqual(words("node 'a b.mjs' decide --json '{\"reason\":\"a | b\"}'"),['node','a b.mjs','decide','--json','{"reason":"a | b"}']);
 assert.deepEqual(words('node "a b.mjs" decide --json "{\\"reason\\":\\"User\'s café\\\\bar\\"}"'),['node','a b.mjs','decide','--json','{"reason":"User\'s café\\bar"}']);
 assert.deepEqual(words("node 'craft.mjs' decide --json '{\"reason\":\"user'\\''s café\"}'"),['node','craft.mjs','decide','--json','{"reason":"user\'s café"}'],'POSIX escaped apostrophe inside single-quoted string');
 const jsonEscaped=words('node craft.mjs decide --json "{\\"reason\\":\\"line1\\nline2\\t\\r\\/\\u0041\\"}"');
 assert.deepEqual(JSON.parse(jsonEscaped[4]),{reason:'line1\nline2\t\r/A'},'JSON escapes \\n, \\t, \\r, \\/, \\uXXXX are preserved in double quotes');
 for(const c of ['node a | tail -8','node a > file','node a; date','node a && b','node $X','node `x`','node $(x)','node a\ncat b','node "$X"','node "`x`"','node "a\\xb"','cat [.]craft-guide.json','cat a[0].txt'])assert.throws(()=>words(c));
 assert.deepEqual(words("rg '[0-9]' brand.css"),['rg','[0-9]','brand.css'],'quoted character classes remain allowed');
 assert.ok(attemptsGuide(`cd '${skillRoot}'; mkdir -p output; node scripts/craft-guide.mjs begin --state state.json`,dir,skillRoot),'literal cd is resolved before a compound start');
 assert.ok(attemptsGuide(`zsh -lc 'node ${script} begin --state state.json'`,dir,skillRoot),'literal shell wrapper still counts as an attempt');
 assert.ok(attemptsGuide(`node > out ${script} begin --state state.json`,dir,skillRoot),'redirection targets are not arguments or commands');
 assert.ok(!blocked(guard(event('printf unrelated > file'),options)),'inactive work unaffected');
 assert.ok(!blocked(guard(event('cat unrelated | grep craft-guide.mjs'),options)),'unrelated guide mention unaffected');
 for(const command of [
  `printf '%s' 'node ${script} begin --state example.json'`,
  'node /other/scripts/craft-guide.mjs begin --state example.json',
  `printf '%s' > node ${script} begin --state example.json`,
  `printf '%s' 2> node ${script} begin --state example.json`,
  `printf '%s' >> 'node ${script} begin --state example.json'`,
  `cat <<'EOF'\nnode ${script} begin --state example.json\nEOF`,
  `# node ${script} begin --state example.json\ncat README.md`
 ]) {
  assert.ok(!blocked(guard(event(command),options)),'examples and other scripts do not activate preparation');
  assert.ok(!blocked(guard(event('cat README.md'),options)),'unrelated session stays inactive');
 }
 assert.ok(blocked(guard(event(`node ${script} begin --state ${statePath} | tail -8`),options)),'shortened first packet blocked');
 assert.ok(blocked(guard(event('printf fallback > index.html'),options)),'malformed start cannot silently fall back to authoring');
 for(const args of [`--state ${statePath} --reason cancelled --unexpected`,'--reason cancelled',`--state ${statePath}`,`--state ${statePath} --reason x --reason y`]) {
  assert.ok(blocked(guard(event(`node ${script} cancel ${args}`),options)),'invalid cancellation is rejected before changing the registry');
  assert.ok(blocked(guard(event('cat README.md'),options)),'invalid cancellation leaves preparation active');
 }
 assert.ok(!blocked(guard(event(`node ${script} cancel --state ${statePath} --reason 'Test cancelled'`),options)),'cancel works even before a state exists');
 assert.ok(!blocked(guard(event('printf unrelated > file'),options)),'cancellation restores unrelated work');
 const occupied=join(dir,'unrelated.json');writeFileSync(occupied,'{"unrelated":true}');
 assert.ok(!blocked(guard(event(`node ${script} begin --state ${occupied}`),options)));
 assert.throws(()=>main(['begin','--state',occupied]),/EEXIST/);
 assert.ok(blocked(guard(event('printf fallback > index.html'),options)),'failed start remains explicit, not a silent bypass');
 assert.ok(!blocked(guard(event(`node ${script} cancel --state ${occupied} --reason 'Task cancelled'`),options)));
 main(['cancel','--state',occupied,'--reason','Task cancelled']);
 assert.equal(readFileSync(occupied,'utf8'),'{"unrelated":true}','recovery preserves the unrelated file');
 assert.ok(!blocked(guard(event('printf unrelated > file'),options)),'failed begin can be cancelled without editing the registry');
 assert.ok(!blocked(guard(event(`node ${script} begin --state ${statePath}`),options)));
 const base=curriculum();const state={schema:1,edition:base.edition,extra:[],acknowledged:0,phase:'reading',pending:'receipt',plan:null};
 writeFileSync(statePath,JSON.stringify(state));
 assert.ok(blocked(guard(event('printf premature > index.html'),options)));
 assert.ok(blocked(guard({...event(''),tool_name:'Write',tool_input:{file_path:'index.html',content:'x'}},options)));
 assert.ok(blocked(guard({...event(''),tool_name:'Read',tool_input:{file_path:statePath}},options)),'no reading receipts from state during delivery');
 assert.ok(blocked(guard(event(`node ${script} next --state ${statePath} --receipt receipt | head -1`),options)));
 assert.ok(blocked(guard(event(`python3 -c "print('craft-guide.mjs')"`),options)));
 assert.ok(!blocked(guard(event(`node ${script} status --state ${statePath}`),options)));
 // Batch read --path ... --pick ... is allowed during reading phase while direct shell access to library/ and state stays blocked.
 const pickResource='skills/taste-skill/sections/';
 assert.ok(!blocked(guard(event(`node ${script} read --path ${pickResource} --pick 01,02`),options)),'guide read --pick is allowed during reading phase');
 const readingPick=spawnSync(process.execPath,[script,'read','--path',pickResource,'--pick','01,02'],{cwd:dir,encoding:'utf8',env:{...process.env,TMPDIR:dir}});
 assert.equal(readingPick.status,0,readingPick.stderr);
 assert.ok(readingPick.stdout.startsWith(`LIBRARY ${pickResource} [pick=01,02] 1/1\n`),'observed read --pick works during reading phase in 1 call');
 assert.ok(blocked(guard(event(`node ${script} read --path ${pickResource} --pick 01,02 | head -5`),options)),'piped read --pick stays blocked during reading phase');
 assert.ok(blocked(guard(event(`cat ${join(skillRoot,'library/skills/taste-skill/sections/01-0-brief-inference-read-the-room-before-anything-.md')}`),options)),'direct shell read of library section stays blocked during reading phase');
 // The printed Next works from another cwd in the Codex form (session cwd, command only).
 const status=spawnSync(process.execPath,[script,'status','--state',statePath],{cwd:dir,encoding:'utf8',env:{...process.env,TMPDIR:dir}});
 assert.equal(status.status,0,status.stderr);
 const next=status.stdout.match(/^Next: (.+)$/m)[1],elsewhere=join(dir,'elsewhere');mkdirSync(elsewhere);
 assert.ok(!blocked(guard({session_id:'unit',hook_event_name:'PreToolUse',cwd:dir,tool_name:'Bash',tool_input:{command:next}},options)),'printed Next is a recognized guide command');
 const advanced=spawnSync(process.execPath,words(next).slice(1),{cwd:elsewhere,encoding:'utf8',env:{...process.env,TMPDIR:dir}});
 assert.equal(advanced.status,0,advanced.stderr);assert.equal(JSON.parse(readFileSync(statePath,'utf8')).acknowledged,1,'printed Next advances delivery');
 state.phase='choose';state.acknowledged=base.pages.length;writeFileSync(statePath,JSON.stringify(state));
 assert.ok(!blocked(guard({...event(''),tool_name:'ToolSearch'},options)));
 assert.ok(!blocked(guard({...event(''),tool_name:'ask_question'},options)),'ask_question allowed while choosing');
 assert.ok(!blocked(guard({...event(''),tool_name:'update_steps'},options)),'update_steps allowed while choosing');
 // Real client forms while choosing: Claude Code reports the execution cwd; Codex
 // reported the session directory and only the command (host-probe/events.jsonl).
 const work=join(dir,'work');mkdirSync(work);
 const projectBrand=join(work,'brand.css');writeFileSync(projectBrand,':root{--bg:#fff}\n');
 const forms={claude:command=>({...event(command),cwd:work,tool_input:{command,description:'Read library file'}}),codex:command=>({session_id:'unit',hook_event_name:'PreToolUse',cwd:dir,tool_name:'Bash',tool_input:{command}})};
 const resource='skills/dashboard/ENTRY.md',child=()=>spawnSync(process.execPath,[script,'read','--path',resource],{cwd:work,encoding:'utf8',env:{...process.env,TMPDIR:dir}});
 for(const [client,form] of Object.entries(forms)) {
  const libPath=join(skillRoot,'library');
  assert.ok(blocked(guard(form(`cat ${join(libPath,resource)}`),options)),client+': shell reading of library/ stays blocked while choosing');
  assert.ok(blocked(guard(form(`rg dashboard ${libPath}`),options)),client+': rg on library/ stays blocked while choosing');
  assert.ok(blocked(guard(form(`rg -e. ${libPath}`),options)),client+': B2 rg -e. on library/ blocked');
  assert.ok(blocked(guard(form(`rg -ne. ${libPath}`),options)),client+': B2 rg -ne. on library/ blocked');
  assert.ok(blocked(guard(form(`rg -e. --mmap ${libPath}`),options)),client+': C4 rg -e. --mmap on library/ blocked');
  assert.ok(blocked(guard(form(`grep -r -e. ${libPath}`),options)),client+': B2 grep -r -e. on library/ blocked');
  assert.ok(blocked(guard(form(`grep -re. ${libPath}`),options)),client+': B2 grep -re. on library/ blocked');
  assert.ok(blocked(guard(form(`grep -re. --color ${libPath}`),options)),client+': C4 grep -re. --color on library/ blocked');
  assert.ok(blocked(guard(form(`grep -re. --context ${libPath}`),options)),client+': C4 grep -re. --context on library/ blocked');
  assert.ok(blocked(guard(form(`cat ${join(dir,'[.]craft-guide.json')}`),options)),client+': B2 glob bracket bypass blocked');
  assert.ok(blocked(guard(form(`cat ${join(dir,'[s]tate.json')}`),options)),client+': B2 glob bracket state bypass blocked');
  assert.ok(blocked(guard(form(`rg -n "." ${skillRoot}`),options)),client+': B2 rg on skillRoot ancestor of library/ blocked');
  assert.ok(blocked(guard(form(`grep -rn "." ${skillRoot}`),options)),client+': B2 grep -rn on skillRoot ancestor blocked');
  assert.ok(blocked(guard(form(`grep -rnE "." ${skillRoot}`),options)),client+': B2 grep -rnE on skillRoot ancestor blocked');
  assert.ok(blocked(guard(form(`ls -R ${skillRoot}`),options)),client+': B2 ls -R on skillRoot ancestor blocked');
  assert.ok(blocked(guard(form(`rg --hidden -e. ${dir}`),options)),client+': B2 rg --hidden -e. on tmp dir containing state blocked');
  assert.ok(blocked(guard(form(`rg -f ${statePath} ${projectBrand}`),options)),client+': B2 rg -f pattern file blocked');
  assert.ok(blocked(guard(form(`grep -f ${statePath} ${projectBrand}`),options)),client+': B2 grep -f pattern file blocked');
  assert.ok(blocked(guard(form(`grep -rf ${statePath} ${projectBrand}`),options)),client+': B2 grep -rf pattern file blocked');
  assert.ok(blocked(guard(form(`rg -n "." /`),options)),client+': B2 rg on filesystem root blocked');
  assert.ok(blocked(guard(form(`ls -R /`),options)),client+': B2 ls -R on filesystem root blocked');
  assert.ok(blocked(guard(form(`cat ${statePath}`),options)),client+': shell reading of active.state stays blocked while choosing');
  assert.ok(!blocked(guard(form(`cat ${projectBrand}`),options)),client+': read-only cat on project file allowed while choosing');
  assert.ok(!blocked(guard(form(`rg --max-count 5 bg ${projectBrand}`),options)),client+': read-only rg on project file allowed while choosing');
  assert.ok(!blocked(guard(form(`rg -n bg ${projectBrand}`),options)),client+': read-only rg -n on project file allowed while choosing');
  assert.ok(!blocked(guard(form(`rg -ebg ${projectBrand}`),options)),client+': read-only rg -ebg on project file allowed while choosing');
  assert.ok(!blocked(guard(form(`grep -n bg ${projectBrand}`),options)),client+': read-only grep -n on project file allowed while choosing');
  assert.ok(!blocked(guard(form(`ls ${work}`),options)),client+': read-only ls on project work dir allowed while choosing');
  assert.ok(!blocked(guard(form(`sed -n 1,5p ${projectBrand}`),options)),client+': safe sed -n print on project file allowed while choosing');
  assert.ok(blocked(guard(form(`sed -i s/fff/000/ ${projectBrand}`),options)),client+': mutating sed -i stays blocked while choosing');
  assert.ok(blocked(guard(form(`node ${script} read --path ${resource} | head -5`),options)),client+': shortened guide read is blocked');
  assert.ok(!blocked(guard(form(`node ${script} read --path ${resource}`),options)),client+': guide read is allowed while choosing');
  const out=child();assert.equal(out.status,0,client+': '+out.stderr);assert.ok(out.stdout.startsWith(`LIBRARY ${resource} 1/`),client+': observed read returns the page');
  assert.equal(child().status,2,client+': the observed proof is single-use');
  // Batch read --pick allowed while choosing; piped --pick and direct shell reads of sections/ stay blocked.
  assert.ok(blocked(guard(form(`cat ${join(libPath,'skills/taste-skill/sections/01-0-brief-inference-read-the-room-before-anything-.md')}`),options)),client+': direct shell read of split section stays blocked while choosing');
  assert.ok(blocked(guard(form(`node ${script} read --path ${pickResource} --pick 01,02 | head -5`),options)),client+': piped read --pick stays blocked while choosing');
  assert.ok(!blocked(guard(form(`node ${script} read --path ${pickResource} --pick 01,02`),options)),client+': guide read --pick allowed while choosing');
  const pickOut=spawnSync(process.execPath,[script,'read','--path',pickResource,'--pick','01,02'],{cwd:work,encoding:'utf8',env:{...process.env,TMPDIR:dir}});
  assert.equal(pickOut.status,0,client+': '+pickOut.stderr);
  assert.ok(pickOut.stdout.startsWith(`LIBRARY ${pickResource} [pick=01,02] 1/1\n`),client+': observed read --pick returns picked sections in 1 call');
  assert.equal(spawnSync(process.execPath,[script,'read','--path',pickResource,'--pick','01,02'],{cwd:work,encoding:'utf8',env:{...process.env,TMPDIR:dir}}).status,2,client+': read --pick proof is single-use');
  // Guard allows reading canonical references/inspection.md (verify.mjs failure hint) while blocking piped variants.
  assert.ok(!blocked(guard(form(`node ${script} read --path references/inspection.md`),options)),client+': guide read --path references/inspection.md allowed');
  const refOut=spawnSync(process.execPath,[script,'read','--path','references/inspection.md'],{cwd:work,encoding:'utf8',env:{...process.env,TMPDIR:dir}});
  assert.equal(refOut.status,0,client+': '+refOut.stderr);
  assert.ok(refOut.stdout.startsWith('LIBRARY references/inspection.md 1/')&&refOut.stdout.includes('--resolutions'),client+': observed read references/inspection.md returns content');
  assert.ok(blocked(guard(form(`node ${script} read --path references/inspection.md | head -5`),options)),client+': piped read references/inspection.md blocked');
 }
 assert.ok(!blocked(guard({...event(''),tool_name:'Read',tool_input:{file_path:join(skillRoot,'library',resource)}},options)),'a client read tool also works while choosing');
 assert.ok(blocked(guard(event('echo premature > index.html'),options)),'choosing is not authoring');
 const plan={visualPath:'direct',reason:'test',tools:{generation:{status:'unknown',evidence:'not checked'},viewing:{status:'unknown',evidence:'not checked'}},visualContract:{source:'project-brand',brandSource:'brand/tokens.css fixture'},capabilities:Object.fromEntries(capabilities.map(c=>[c.id,{choice:'skip',evidence:'fixture'}]))};
 state.plan=plan;state.phase='ready';writeFileSync(statePath,JSON.stringify(state));
 assert.ok(existsSync(registryFor('unit')),'registry exists before ready cleanup');
 assert.ok(!blocked(guard(event('cat x | tail -1; echo y > index.html'),options)),'ready authoring unaffected');
 assert.equal(existsSync(registryFor('unit')),false,'registry is deleted automatically once phase reaches ready');
 assert.ok(!blocked(guard({...event(''),tool_name:'Write',tool_input:{file_path:'index.html'}},options)));
 // status on an already-ready state in a fresh session is allowed and does not create pendingStart.
 const freshStatus=guard({session_id:'fresh-ready-session',cwd:dir,tool_name:'Bash',tool_input:{command:`node ${script} status --state ${statePath}`}},options);
 assert.ok(!blocked(freshStatus),'status on ready .craft-guide.json in a new session is allowed');
 assert.equal(existsSync(registryFor('fresh-ready-session')),false,'status on ready state does not pin a registry or pendingStart');
 assert.ok(!blocked(guard({session_id:'fresh-ready-session',cwd:dir,tool_name:'Bash',tool_input:{command:'echo ok > index.html'}},options)),'fresh session remains unblocked after status on ready state');
 // Deleting .craft-guide.json after ready cleanup must not break the session.
 unlinkSync(statePath);
 assert.ok(!blocked(guard(event('echo after-delete > index.html'),options)),'deleting .craft-guide.json after ready does not break session');
 // Registry is also deleted automatically when phase === cancelled.
 const cancelStatePath=join(dir,'cancelled-state.json');
 assert.ok(!blocked(guard({session_id:'cancel-cleanup',cwd:dir,tool_name:'Bash',tool_input:{command:`node ${script} begin --state ${cancelStatePath}`}},options)));
 writeFileSync(cancelStatePath,JSON.stringify({...state,phase:'cancelled',plan:null}));
 assert.ok(existsSync(registryFor('cancel-cleanup')));
 assert.ok(!blocked(guard({session_id:'cancel-cleanup',cwd:dir,tool_name:'Bash',tool_input:{command:'echo ok > out.html'}},options)),'cancelled phase unblocks session');
 assert.equal(existsSync(registryFor('cancel-cleanup')),false,'registry is deleted automatically when phase === cancelled');
 unlinkSync(cancelStatePath);
 assert.ok(!blocked(guard({session_id:'cancel-cleanup',cwd:dir,tool_name:'Bash',tool_input:{command:'echo still-ok > out.html'}},options)),'deleting cancelled state does not break session');
 // Corrupt registry blocks authoring/begin until cleared by cancel.
 const corruptReg=registryFor('corrupt-session');
 mkdirSync(data,{recursive:true});
 writeFileSync(corruptReg,'{not-valid-json');
 assert.ok(blocked(guard({session_id:'corrupt-session',cwd:dir,tool_name:'Bash',tool_input:{command:'echo x > index.html'}},options)),'corrupt registry blocks arbitrary authoring');
 assert.ok(blocked(guard({session_id:'corrupt-session',cwd:dir,tool_name:'Bash',tool_input:{command:`node ${script} begin --state ${statePath}`}},options)),'corrupt registry blocks begin until cleared');
 assert.ok(!blocked(guard({session_id:'corrupt-session',cwd:dir,tool_name:'Bash',tool_input:{command:`node ${script} cancel --state ${statePath} --reason 'Clear corrupt registry'`}},options)),'cancel clears corrupt registry');
 assert.equal(existsSync(corruptReg),false,'corrupt registry file removed by cancel');
 assert.ok(!blocked(guard({session_id:'corrupt-session',cwd:dir,tool_name:'Bash',tool_input:{command:'echo ok > index.html'}},options)),'session works normally after clearing corrupt registry');
 writeFileSync(statePath,JSON.stringify(state));
 const b=guard({...event(`node ${script} begin --state ${statePath}`),session_id:'other'},options);assert.ok(!blocked(b),'session isolation');
 // Antigravity PreToolUse event shape (toolCall + conversationId, decision: allow/deny)
 const agyDir=mkdtempSync(join(dir,'agy-')),agyState=join(agyDir,'state.json');
 const agyCmd=CommandLine=>({conversationId:'agy-conv-1',cwd:agyDir,hookEventName:'PreToolUse',toolCall:{id:'tc1',name:'run_command',args:{CommandLine}}});
 const agyBlocked=result=>result.decision==='deny';
 const agyAllowed=result=>result.decision==='allow';
 assert.ok(agyBlocked(guard(agyCmd(`node ${script} begin --no-guard --state ${agyState}`),options)),'antigravity: --no-guard rejected when host guard is active');
 assert.ok(agyAllowed(guard(agyCmd(`node ${script} begin --state ${agyState}`),options)),'antigravity: begin allowed and observed');
 writeFileSync(agyState,JSON.stringify({...state,phase:'reading',acknowledged:0,pending:'receipt',plan:null}));
 assert.ok(agyBlocked(guard({conversationId:'agy-conv-1',cwd:agyDir,hookEventName:'PreToolUse',toolCall:{id:'tc2',name:'write_to_file',args:{TargetFile:'index.html'}}},options)),'antigravity: premature write_to_file blocked');
 writeFileSync(agyState,JSON.stringify({...state,phase:'choose',acknowledged:base.pages.length,pending:null,plan:null}));
 assert.ok(agyAllowed(guard({conversationId:'agy-conv-1',cwd:agyDir,hookEventName:'PreToolUse',toolCall:{id:'tc3',name:'read_file',args:{Path:join(skillRoot,'library',resource)}}},options)),'antigravity: read_file allowed while choosing');
 assert.ok(agyAllowed(guard({conversationId:'agy-conv-1',cwd:agyDir,hookEventName:'PreToolUse',toolCall:{id:'tc4',name:'ask_question',args:{}}},options)),'antigravity: ask_question allowed while choosing');
 assert.ok(agyAllowed(guard({conversationId:'agy-conv-1',cwd:agyDir,hookEventName:'PreToolUse',toolCall:{id:'tc5',name:'update_steps',args:{}}},options)),'antigravity: update_steps allowed while choosing');
 assert.ok(agyAllowed(guard(agyCmd(`node ${script} read --path ${resource}`),options)),'antigravity: guide read allowed while choosing');
 const agyRead=spawnSync(process.execPath,[script,'read','--path',resource],{cwd:agyDir,encoding:'utf8',env:{...process.env,TMPDIR:dir}});
 assert.equal(agyRead.status,0,agyRead.stderr);
 assert.ok(agyRead.stdout.startsWith(`LIBRARY ${resource} 1/`),'antigravity: observed read returns the page');
 assert.ok(agyAllowed(guard(agyCmd(`node ${script} read --path library/${pickResource} --pick 01,02`),options)),'antigravity: guide read --pick with library/ prefix allowed while choosing');
 const agyPick=spawnSync(process.execPath,[script,'read','--path',`library/${pickResource}`,'--pick','01,02'],{cwd:agyDir,encoding:'utf8',env:{...process.env,TMPDIR:dir}});
 assert.equal(agyPick.status,0,agyPick.stderr);
 assert.ok(agyPick.stdout.startsWith(`LIBRARY ${pickResource} [pick=01,02] 1/1\n`),'antigravity: observed read --pick returns picked sections in 1 call');
 // Antigravity malformed stdin with "conversationId" fails closed with { decision: "deny" }.
 const badAgyStdin=spawnSync(process.execPath,[guardScript],{input:'{"conversationId":"agy-broken","toolCall":{',encoding:'utf8'});
 assert.equal(badAgyStdin.status,0,badAgyStdin.stderr);
 const badAgyResult=JSON.parse(badAgyStdin.stdout);
 assert.equal(badAgyResult.decision,'deny','antigravity malformed stdin fails closed with decision: deny');
 assert.match(badAgyResult.reason,/Workflow guard failed/);
 assert.equal(badAgyResult.hookSpecificOutput,undefined,'antigravity fail-closed response uses Antigravity schema');
 // Generic --no-guard mode works without host guard proof
 const noGuardState=join(agyDir,'no-guard-state.json');
 const noGuardBegin=spawnSync(process.execPath,[script,'begin','--no-guard','--state',noGuardState],{cwd:agyDir,encoding:'utf8',env:{...process.env,TMPDIR:dir}});
 assert.equal(noGuardBegin.status,0,noGuardBegin.stderr);
 assert.ok(noGuardBegin.stdout.includes('--no-guard'),'no-guard mode propagates --no-guard in Next command');
 const noGuardCancel=spawnSync(process.execPath,[script,'cancel','--no-guard','--state',noGuardState,'--reason','test'],{cwd:agyDir,encoding:'utf8',env:{...process.env,TMPDIR:dir}});
 assert.equal(noGuardCancel.status,0,noGuardCancel.stderr);
 console.log('guard: pipelines, redirection, wrappers, premature writes, receipt reads, route selection, printed Next and library reading in client event forms (Claude, Codex, Antigravity), --no-guard generic mode, unrelated work and session isolation passed');
}finally{rmSync(dir,{recursive:true,force:true});}
