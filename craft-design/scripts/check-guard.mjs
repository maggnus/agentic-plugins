import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,writeFileSync,readFileSync,existsSync,mkdirSync,unlinkSync,symlinkSync,linkSync,chmodSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {guard,words,attemptsGuide,isAllowedPacketShellRead} from '../hooks/guard.mjs';
import {skillRoot,curriculum,capabilities,main} from '../skills/craft-design/scripts/craft-guide.mjs';
import {statelessPacketDirectory} from '../skills/craft-design/scripts/guide-runtime.mjs';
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
 // Narrow read-only exception in reading phase: .craft-guide-packet.md & .system_generated/steps/<id>/output.txt.
 const packetPath=join(dir,'.craft-guide-packet.md');
 writeFileSync(packetPath,'CRAFT GUIDE 1/1\nfull packet body\n');
 const stepDir=join(dir,'.system_generated/steps/42');
 mkdirSync(stepDir,{recursive:true});
 const stepOutput=join(stepDir,'output.txt');
 writeFileSync(stepOutput,'truncated stdout output\n');
 const stepOther=join(stepDir,'other.txt');
 writeFileSync(stepOther,'other step file\n');
 const tmpStepOutput='/tmp/craft-guard-probe-test/.system_generated/steps/42/output.txt';
 const geminiStepOutput='~/.gemini/antigravity-cli/brain/test-conv/.system_generated/steps/step_7/output.txt';
 const projectIndex=join(dir,'index.html');
 writeFileSync(projectIndex,'<!doctype html><p>hi</p>');
 const libDirections=join(skillRoot,'library/directions.md');

 // Claude format (Read + file_path)
 assert.ok(!blocked(guard({...event(''),tool_name:'Read',tool_input:{file_path:packetPath}},options)),'claude reading: Read on .craft-guide-packet.md allowed');
 assert.ok(!blocked(guard({...event(''),tool_name:'Read',tool_input:{file_path:stepOutput}},options)),'claude reading: Read on local .system_generated/steps/42/output.txt allowed');
 assert.ok(!blocked(guard({...event(''),tool_name:'Read',tool_input:{file_path:tmpStepOutput}},options)),'claude reading: Read on /tmp/.../.system_generated/steps/42/output.txt allowed');
 assert.ok(!blocked(guard({...event(''),tool_name:'Read',tool_input:{file_path:geminiStepOutput}},options)),'claude reading: Read on ~/.gemini/.../output.txt allowed');
 // Codex format (read_file + path)
 assert.ok(!blocked(guard({session_id:'unit',cwd:dir,tool_name:'read_file',tool_input:{path:packetPath}},options)),'codex reading: read_file on .craft-guide-packet.md allowed');
 assert.ok(!blocked(guard({session_id:'unit',cwd:dir,tool_name:'read_file',tool_input:{path:tmpStepOutput}},options)),'codex reading: read_file on /tmp/.../.system_generated/steps/42/output.txt allowed');
 // Negative security probes in reading phase (Claude & Codex)
 assert.ok(blocked(guard({...event(''),tool_name:'Write',tool_input:{file_path:packetPath,content:'x'}},options)),'claude reading: Write on .craft-guide-packet.md denied');
 assert.ok(blocked(guard({...event(''),tool_name:'Edit',tool_input:{file_path:packetPath,old_string:'a',new_string:'b'}},options)),'claude reading: Edit on .craft-guide-packet.md denied');
 assert.ok(blocked(guard({...event(''),tool_name:'Write',tool_input:{file_path:stepOutput,content:'x'}},options)),'claude reading: Write on step output.txt denied');
 assert.ok(blocked(guard({...event(''),tool_name:'Edit',tool_input:{file_path:stepOutput,old_string:'a',new_string:'b'}},options)),'claude reading: Edit on step output.txt denied');
 assert.ok(blocked(guard({session_id:'unit',cwd:dir,tool_name:'write_file',tool_input:{path:packetPath,content:'x'}},options)),'codex reading: write_file on .craft-guide-packet.md denied');
 assert.ok(blocked(guard({session_id:'unit',cwd:dir,tool_name:'edit_file',tool_input:{path:stepOutput,content:'x'}},options)),'codex reading: edit_file on step output.txt denied');
 // Codex CLI compatibility during reading: safe single-file cat/head/tail/sed -n on active .craft-guide-packet.md ALLOWED,
 // while step output, other files, multiple files, pipelines, chaining, globs, and mutating flags stay BLOCKED.
 assert.ok(!blocked(guard(event(`cat ${packetPath}`),options)),'codex reading: single-file cat on .craft-guide-packet.md allowed');
 assert.ok(!blocked(guard(event(`head -n 40 ${packetPath}`),options)),'codex reading: single-file head -n on .craft-guide-packet.md allowed');
 assert.ok(!blocked(guard(event(`tail -n 20 ${packetPath}`),options)),'codex reading: single-file tail -n on .craft-guide-packet.md allowed');
 assert.ok(!blocked(guard(event(`sed -n 1,40p ${packetPath}`),options)),'codex reading: single-file sed -n range on .craft-guide-packet.md allowed');
 assert.ok(!blocked(guard({session_id:'unit',cwd:dir,tool_name:'exec_command',tool_input:{cmd:`cat ${packetPath}`}},options)),'codex exec_command cat on .craft-guide-packet.md allowed');
 assert.ok(blocked(guard(event(`cat ${packetPath} | head -5`),options)),'codex reading: piped cat on packet denied');
 assert.ok(blocked(guard(event(`cat ${packetPath}; echo hi`),options)),'codex reading: chained cat on packet denied');
 assert.ok(blocked(guard(event(`cat ${packetPath} && echo hi`),options)),'codex reading: && cat on packet denied');
 assert.ok(blocked(guard(event(`cat ${packetPath} > /tmp/out`),options)),'codex reading: redirected cat on packet denied');
 assert.ok(blocked(guard(event(`cat ${packetPath} ${projectIndex}`),options)),'codex reading: multi-file cat denied');
 assert.ok(blocked(guard(event(`cat ${join(dir,'.craft-guide-*.md')}`),options)),'codex reading: globbed cat denied');
 assert.ok(blocked(guard(event(`tail -f ${packetPath}`),options)),'codex reading: tail -f on packet denied');
 assert.ok(blocked(guard(event(`sed -i s/a/b/ ${packetPath}`),options)),'codex reading: mutating sed -i on packet denied');
 assert.ok(blocked(guard(event(`cat ${statePath}`),options)),'codex reading: cat on active.state denied');
 assert.ok(blocked(guard(event(`cat ${projectIndex}`),options)),'codex reading: cat on project index.html denied');
 assert.ok(blocked(guard(event(`cat ${libDirections}`),options)),'codex reading: cat on library/directions.md denied');
 assert.ok(blocked(guard(event(`cat ${stepOutput}`),options)),'reading: shell cat on step output.txt denied');
 // Managed stateless temp packet file under UID-scoped join(tmpdir(), 'craft-guide-packets-<uid>')
 const managedDir=statelessPacketDirectory();
 assert.ok(managedDir.endsWith('craft-guide-packets-'+(process.getuid?.()??'user')),'statelessPacketDirectory is UID-scoped');
 mkdirSync(managedDir,{recursive:true,mode:0o700});
 chmodSync(managedDir,0o700);
 const managedPacket=join(managedDir,'packet-0123456789abcdef.md');
 writeFileSync(managedPacket,'LIBRARY references/inspection.md 1/1\nfull body\n',{mode:0o600});
 chmodSync(managedPacket,0o600);
 const wideModePacket=join(managedDir,'packet-1111222233334444.md');
 writeFileSync(wideModePacket,'LIBRARY references/inspection.md 1/1\nspoofed\n',{mode:0o644});
 chmodSync(wideModePacket,0o644);
 const badManagedName=join(managedDir,'arbitrary.md');
 writeFileSync(badManagedName,'not a managed packet\n');
 const symManagedPacket=join(managedDir,'packet-fedcba9876543210.md');
 try{unlinkSync(symManagedPacket);}catch{}
 symlinkSync(libDirections,symManagedPacket);
 try {
  assert.ok(!blocked(guard({...event(''),tool_name:'Read',tool_input:{file_path:managedPacket}},options)),'claude reading: Read on managed stateless packet allowed');
  assert.ok(!blocked(guard({session_id:'unit',cwd:dir,tool_name:'read_file',tool_input:{path:managedPacket}},options)),'codex reading: read_file on managed stateless packet allowed');
  assert.ok(!blocked(guard(event(`cat ${managedPacket}`),options)),'codex reading: cat on managed stateless packet allowed');
  assert.ok(!blocked(guard(event(`sed -n 1,10p ${managedPacket}`),options)),'codex reading: sed -n on managed stateless packet allowed');
  if(process.platform!=='win32'){
   assert.ok(blocked(guard({...event(''),tool_name:'Read',tool_input:{file_path:wideModePacket}},options)),'reading: Read on group/world-readable (0644) managed packet denied');
   assert.ok(blocked(guard(event(`cat ${wideModePacket}`),options)),'reading: cat on group/world-readable (0644) managed packet denied');
   chmodSync(managedDir,0o755);
   try {
    assert.ok(blocked(guard({...event(''),tool_name:'Read',tool_input:{file_path:managedPacket}},options)),'reading: Read denied when managed packet dir is group/world-accessible (0755)');
    assert.ok(blocked(guard(event(`cat ${managedPacket}`),options)),'reading: cat denied when managed packet dir is group/world-accessible (0755)');
   } finally { chmodSync(managedDir,0o700); }
   // writeManagedPacketFile refuses to write into a pre-created 0777 managed packet dir.
   const badTmp=join(dir,'bad-tmp-dir');
   const badPkgDir=join(badTmp,'craft-guide-packets-'+(process.getuid?.()??'user'));
   mkdirSync(badPkgDir,{recursive:true});
   chmodSync(badPkgDir,0o777);
   const badWriteRes=spawnSync(process.execPath,[script,'read','--no-guard','--path','references/inspection.md'],{cwd:dir,encoding:'utf8',env:{...process.env,TMPDIR:badTmp}});
   assert.notEqual(badWriteRes.status,0,'writeManagedPacketFile refuses 0777 managed packet dir');
   assert.match(badWriteRes.stderr,/Refusing to write stateless packet/i);
  }
  assert.ok(blocked(guard({...event(''),tool_name:'Read',tool_input:{file_path:badManagedName}},options)),'reading: Read on non-matching filename in managed packet dir denied');
  assert.ok(blocked(guard(event(`cat ${badManagedName}`),options)),'reading: cat on non-matching filename in managed packet dir denied');
  assert.ok(blocked(guard({...event(''),tool_name:'Read',tool_input:{file_path:symManagedPacket}},options)),'reading: Read on symlinked managed packet denied');
  assert.ok(blocked(guard(event(`cat ${symManagedPacket}`),options)),'reading: cat on symlinked managed packet denied');
  assert.ok(blocked(guard({...event(''),tool_name:'Write',tool_input:{file_path:managedPacket,content:'x'}},options)),'reading: Write on managed stateless packet denied');
 } finally {
  for(const f of [managedPacket,wideModePacket,badManagedName,symManagedPacket]){try{unlinkSync(f);}catch{}}
 }
 assert.ok(blocked(guard({...event(''),tool_name:'Read',tool_input:{file_path:libDirections}},options)),'claude reading: Read on library/directions.md denied');
 assert.ok(blocked(guard({session_id:'unit',cwd:dir,tool_name:'read_file',tool_input:{path:statePath}},options)),'codex reading: read_file on active.state denied');
 assert.ok(blocked(guard({session_id:'unit',cwd:dir,tool_name:'read_file',tool_input:{path:libDirections}},options)),'codex reading: read_file on library/directions.md denied');
 assert.ok(blocked(guard({...event(''),tool_name:'Read',tool_input:{file_path:projectIndex}},options)),'claude reading: Read on index.html denied');
 assert.ok(blocked(guard({...event(''),tool_name:'Read',tool_input:{file_path:'/etc/passwd'}},options)),'claude reading: Read on /etc/passwd denied');
 assert.ok(blocked(guard({...event(''),tool_name:'Read',tool_input:{file_path:`${stepDir}/../../../state.json`}},options)),'claude reading: path traversal via steps/42/../../../state.json denied');
 assert.ok(blocked(guard({...event(''),tool_name:'Read',tool_input:{file_path:'/tmp/x/.system_generated/steps/42/../../../.craft-guide.json'}},options)),'claude reading: path traversal via /tmp/.../steps/42/../../../.craft-guide.json denied');
 assert.ok(blocked(guard({...event(''),tool_name:'Read',tool_input:{file_path:stepOther}},options)),'claude reading: steps/42/other.txt denied');
 assert.ok(blocked(guard({...event(''),tool_name:'Read',tool_input:{file_path:'steps/42/output.txt'}},options)),'claude reading: relative steps/42/output.txt denied');
 assert.ok(blocked(guard({...event(''),tool_name:'Read',tool_input:{file_path:packetPath,Path:statePath}},options)),'claude reading: dual-field path smuggling denied');
 // Symlink & hardlink escape probes in reading phase
 const symDir=join(dir,'sym-probe'),symState=join(symDir,'.craft-guide.json'),symPacket=join(symDir,'.craft-guide-packet.md');
 mkdirSync(symDir,{recursive:true});
 assert.ok(!blocked(guard({session_id:'sym-unit',cwd:symDir,tool_name:'Bash',tool_input:{command:`node ${script} begin --state ${symState}`}},options)));
 writeFileSync(symState,JSON.stringify(state));
 symlinkSync(libDirections,symPacket);
 assert.ok(blocked(guard({session_id:'sym-unit',cwd:symDir,tool_name:'Read',tool_input:{file_path:symPacket}},options)),'reading: symlink .craft-guide-packet.md -> library/directions.md denied');
 assert.ok(blocked(guard({session_id:'sym-unit',cwd:symDir,tool_name:'Bash',tool_input:{command:`cat ${symPacket}`}},options)),'reading: shell cat on symlink .craft-guide-packet.md denied');
 assert.ok(blocked(guard({session_id:'sym-unit',cwd:symDir,tool_name:'read_file',tool_input:{path:symPacket}},options)),'codex reading: symlink .craft-guide-packet.md -> library/directions.md denied');
 unlinkSync(symPacket);
 symlinkSync(symState,symPacket);
 assert.ok(blocked(guard({session_id:'sym-unit',cwd:symDir,tool_name:'Read',tool_input:{file_path:symPacket}},options)),'reading: symlink .craft-guide-packet.md -> active.state denied');
 unlinkSync(symPacket);
 linkSync(symState,symPacket);
 assert.ok(blocked(guard({session_id:'sym-unit',cwd:symDir,tool_name:'Read',tool_input:{file_path:symPacket}},options)),'reading: hardlink .craft-guide-packet.md -> active.state denied');
 unlinkSync(symPacket);
 linkSync(libDirections,symPacket);
 assert.ok(blocked(guard({session_id:'sym-unit',cwd:symDir,tool_name:'Read',tool_input:{file_path:symPacket}},options)),'R1-B1 claude reading: hardlink .craft-guide-packet.md -> library/directions.md denied');
 assert.ok(blocked(guard({session_id:'sym-unit',cwd:symDir,tool_name:'Bash',tool_input:{command:`cat ${symPacket}`}},options)),'R1-B1 codex reading: shell cat on hardlink .craft-guide-packet.md denied');
 assert.ok(blocked(guard({session_id:'sym-unit',cwd:symDir,tool_name:'read_file',tool_input:{path:symPacket}},options)),'R1-B1 codex reading: hardlink .craft-guide-packet.md -> library/directions.md denied');
 assert.equal(guard({conversationId:'sym-unit',cwd:symDir,toolCall:{name:'read_file',args:{Path:symPacket}}},options).decision,'deny','R1-B1 agy reading: hardlink .craft-guide-packet.md -> library/directions.md denied');
 unlinkSync(symPacket);
 linkSync(projectIndex,symPacket);
 assert.ok(blocked(guard({session_id:'sym-unit',cwd:symDir,tool_name:'Read',tool_input:{file_path:symPacket}},options)),'R1-B1 reading: hardlink .craft-guide-packet.md -> arbitrary project file denied');
 const hlStepDir=join(dir,'.system_generated/steps/96');mkdirSync(hlStepDir,{recursive:true});
 const hlStepOut=join(hlStepDir,'output.txt');
 linkSync(libDirections,hlStepOut);
 assert.ok(blocked(guard({...event(''),tool_name:'Read',tool_input:{file_path:hlStepOut}},options)),'R1-B1 claude reading: hardlink steps/96/output.txt -> library/directions.md denied');
 assert.equal(guard({conversationId:'unit',cwd:dir,toolCall:{name:'read_file',args:{Path:hlStepOut}}},options).decision,'deny','R1-B1 agy reading: hardlink steps/96/output.txt -> library/directions.md denied');
 const symStepDir=join(dir,'.system_generated/steps/99');mkdirSync(symStepDir,{recursive:true});
 const symStepOut=join(symStepDir,'output.txt');
 symlinkSync(libDirections,symStepOut);
 assert.ok(blocked(guard({...event(''),tool_name:'Read',tool_input:{file_path:symStepOut}},options)),'reading: symlink steps/99/output.txt -> library/directions.md denied');
 const symStepTargetDir=join(dir,'other/.system_generated/steps/1');mkdirSync(symStepTargetDir,{recursive:true});
 const symStepTarget=join(symStepTargetDir,'output.txt');writeFileSync(symStepTarget,'other conversation output\n');
 const symStepCrossDir=join(dir,'.system_generated/steps/97');mkdirSync(symStepCrossDir,{recursive:true});
 const symStepCross=join(symStepCrossDir,'output.txt');
 symlinkSync(symStepTarget,symStepCross);
 assert.ok(blocked(guard({...event(''),tool_name:'Read',tool_input:{file_path:symStepCross}},options)),'reading: symlink steps/97/output.txt -> another steps/1/output.txt denied');
 const symParentStep=join(dir,'.system_generated/steps/98');
 symlinkSync(join(skillRoot,'library'),symParentStep);
 assert.ok(blocked(guard({...event(''),tool_name:'Read',tool_input:{file_path:join(symParentStep,'output.txt')}},options)),'reading: symlinked steps/98 -> library/ denied');
 assert.ok(blocked(guard({...event(''),tool_name:'Read',tool_input:{file_path:join(skillRoot,'.system_generated/steps/1/output.txt')}},options)),'reading: steps/output.txt inside skillRoot denied');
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
 // Default status (> 7.5 KB) writes .craft-guide-packet.md with the real Receipt/Next and emits a compact card without the UUID.
 const status=spawnSync(process.execPath,[script,'status','--state',statePath],{cwd:dir,encoding:'utf8',env:{...process.env,TMPDIR:dir}});
 assert.equal(status.status,0,status.stderr);
 assert.ok(Buffer.byteLength(status.stdout,'utf8')<=1800,'default status emits compact card <= 1800 B');
 assert.ok(!status.stdout.includes('Receipt:'),'compact status stdout omits Receipt:');
 assert.ok(!status.stdout.includes('--receipt ' + state.pending),'compact status stdout omits literal receipt token');
 const statusPacketText=readFileSync(join(dir,'.craft-guide-packet.md'),'utf8');
 const next=statusPacketText.match(/^Next: (.+)$/m)[1],elsewhere=join(dir,'elsewhere');mkdirSync(elsewhere);
 assert.ok(!blocked(guard({session_id:'unit',hook_event_name:'PreToolUse',cwd:dir,tool_name:'Bash',tool_input:{command:next}},options)),'printed Next from packet file is a recognized guide command');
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
  assert.ok(Buffer.byteLength(refOut.stdout,'utf8')<=1800,client+': oversized stateless read references/inspection.md emits compact stdout <= 1800 B');
  const refPacketMatch=refOut.stdout.match(/^Packet file: (.+?) \(\d+ bytes\)$/m);
  assert.ok(refPacketMatch&&existsSync(refPacketMatch[1]),client+': oversized stateless read writes managed temp packet file');
  const refPacketBody=readFileSync(refPacketMatch[1],'utf8');
  assert.ok(refPacketBody.startsWith('LIBRARY references/inspection.md 1/')&&refPacketBody.includes('--resolutions'),client+': managed temp packet contains full references/inspection.md content');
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
 assert.ok(agyBlocked(guard(agyCmd(`node ${script} --no-guard begin --state ${agyState}`),options)),'antigravity: leading --no-guard rejected when host guard is active');
 assert.ok(agyBlocked(guard(agyCmd(`node ${script} begin --state ${agyState} --no-guard`),options)),'antigravity: trailing --no-guard rejected when host guard is active');
 assert.ok(attemptsGuide(`node ${script} --no-guard begin --state ${agyState} | head -5`,agyDir,skillRoot),'attemptsGuide catches piped leading --no-guard begin');
 assert.ok(agyAllowed(guard(agyCmd(`node ${script} begin --state ${agyState}`),options)),'antigravity: begin allowed and observed');
 writeFileSync(agyState,JSON.stringify({...state,phase:'reading',acknowledged:0,pending:'receipt',plan:null}));
 const agyPacket=join(agyDir,'.craft-guide-packet.md');
 writeFileSync(agyPacket,'CRAFT GUIDE 1/1\nfull packet\n');
 assert.ok(agyAllowed(guard({conversationId:'agy-conv-1',cwd:agyDir,hookEventName:'PreToolUse',toolCall:{id:'tc-rf1',name:'read_file',args:{Path:agyPacket}}},options)),'antigravity reading: read_file on .craft-guide-packet.md allowed');
 assert.ok(agyAllowed(guard({conversationId:'agy-conv-1',cwd:agyDir,hookEventName:'PreToolUse',toolCall:{id:'tc-vf1',name:'view_file',args:{AbsolutePath:agyPacket}}},options)),'antigravity reading: view_file on .craft-guide-packet.md allowed');
 assert.ok(agyAllowed(guard({conversationId:'agy-conv-1',cwd:agyDir,hookEventName:'PreToolUse',toolCall:{id:'tc-rf2',name:'read_file',args:{Path:tmpStepOutput}}},options)),'antigravity reading: read_file on /tmp/.../.system_generated/steps/42/output.txt allowed');
 assert.ok(agyAllowed(guard({conversationId:'agy-conv-1',cwd:agyDir,hookEventName:'PreToolUse',toolCall:{id:'tc-rf3',name:'read_file',args:{Path:geminiStepOutput}}},options)),'antigravity reading: read_file on ~/.gemini/.../output.txt allowed');
 assert.ok(agyBlocked(guard({conversationId:'agy-conv-1',cwd:agyDir,hookEventName:'PreToolUse',toolCall:{id:'tc-wf1',name:'write_file',args:{Path:agyPacket,Content:'x'}}},options)),'antigravity reading: write_file on .craft-guide-packet.md denied');
 assert.ok(agyBlocked(guard({conversationId:'agy-conv-1',cwd:agyDir,hookEventName:'PreToolUse',toolCall:{id:'tc-ef1',name:'edit_file',args:{Path:agyPacket,Target:'a',Replacement:'b'}}},options)),'antigravity reading: edit_file on .craft-guide-packet.md denied');
 assert.ok(agyBlocked(guard({conversationId:'agy-conv-1',cwd:agyDir,hookEventName:'PreToolUse',toolCall:{id:'tc-rf-edit',name:'replace_file_content',args:{TargetFile:tmpStepOutput}}},options)),'antigravity reading: replace_file_content on step output.txt denied');
 assert.ok(agyBlocked(guard({conversationId:'agy-conv-1',cwd:agyDir,hookEventName:'PreToolUse',toolCall:{id:'tc-rf-state',name:'read_file',args:{Path:agyState}}},options)),'antigravity reading: read_file on active.state denied');
 assert.ok(agyBlocked(guard({conversationId:'agy-conv-1',cwd:agyDir,hookEventName:'PreToolUse',toolCall:{id:'tc-rf-lib',name:'read_file',args:{Path:libDirections}}},options)),'antigravity reading: read_file on library/directions.md denied');
 assert.ok(agyBlocked(guard({conversationId:'agy-conv-1',cwd:agyDir,hookEventName:'PreToolUse',toolCall:{id:'tc-rf-trav',name:'read_file',args:{Path:'/tmp/x/.system_generated/steps/42/../../../.craft-guide.json'}}},options)),'antigravity reading: path traversal denied');
 assert.ok(agyBlocked(guard({conversationId:'agy-conv-1',cwd:agyDir,hookEventName:'PreToolUse',toolCall:{id:'tc-rf-other',name:'read_file',args:{Path:stepOther}}},options)),'antigravity reading: steps/42/other.txt denied');
 unlinkSync(agyPacket);
 symlinkSync(libDirections,agyPacket);
 assert.ok(agyBlocked(guard({conversationId:'agy-conv-1',cwd:agyDir,hookEventName:'PreToolUse',toolCall:{id:'tc-rf-sym',name:'read_file',args:{Path:agyPacket}}},options)),'antigravity reading: symlink .craft-guide-packet.md -> library/directions.md denied');
 unlinkSync(agyPacket);
 assert.ok(agyBlocked(guard({conversationId:'agy-conv-1',cwd:agyDir,hookEventName:'PreToolUse',toolCall:{id:'tc2',name:'write_to_file',args:{TargetFile:'index.html'}}},options)),'antigravity: premature write_to_file blocked');
 // --packet-file flag support across guard + real observed CLI execution (Antigravity & Claude)
 const agyPfDir=mkdtempSync(join(dir,'agy-pf-')),agyPfState=join(agyPfDir,'.craft-guide.json');
 const agyPfCmd=CommandLine=>({conversationId:'agy-pf-conv',cwd:agyPfDir,hookEventName:'PreToolUse',toolCall:{id:'tc-pf',name:'run_command',args:{CommandLine}}});
 assert.ok(agyAllowed(guard(agyPfCmd(`node ${script} begin --state ${agyPfState} --packet-file`),options)),'antigravity: craft-guide.mjs begin --state ... --packet-file allowed');
 const agyPfBegin=spawnSync(process.execPath,[script,'begin','--state',agyPfState,'--packet-file'],{cwd:agyPfDir,encoding:'utf8',env:{...process.env,TMPDIR:dir}});
 assert.equal(agyPfBegin.status,0,agyPfBegin.stderr);
 assert.ok(Buffer.byteLength(agyPfBegin.stdout,'utf8')<=1800,'antigravity: observed begin --packet-file prints compact card');
 assert.equal(existsSync(join(agyPfDir,'.craft-guide-packet.md')),true,'antigravity: observed begin --packet-file creates .craft-guide-packet.md');
 assert.ok(agyAllowed(guard({conversationId:'agy-pf-conv',cwd:agyPfDir,hookEventName:'PreToolUse',toolCall:{id:'tc-pf-read',name:'read_file',args:{Path:join(agyPfDir,'.craft-guide-packet.md')}}},options)),'antigravity: read_file on freshly created .craft-guide-packet.md allowed');
 assert.ok(agyAllowed(guard(agyPfCmd(`node ${script} read --path skills/taste-skill/sections/ --pick 01,02 --state ${agyPfState} --packet-file`),options)),'antigravity: read --state --packet-file allowed');
 assert.ok(agyBlocked(guard(agyPfCmd(`node ${script} read --path skills/taste-skill/sections/ --pick 01,02 --state ${agyState} --packet-file`),options)),'antigravity: read --state with different state denied while active');
 assert.ok(agyBlocked(guard(agyPfCmd(`node ${script} read --path references/inspection.md --packet-file`),options)),'antigravity: --packet-file without --state denied');
 assert.ok(agyBlocked(guard(agyPfCmd(`node ${script} begin --state --packet-file`),options)),'antigravity: begin --state --packet-file (missing state value) denied');
 assert.ok(agyBlocked(guard(agyPfCmd(`node ${script} cancel --state ${agyPfState} --reason 'stop' --packet-file`),options)),'antigravity: cancel with --packet-file denied');
 assert.ok(agyAllowed(guard(agyPfCmd(`node ${script} cancel --state ${agyPfState} --reason 'cleanup'`),options)),'antigravity: plain cancel allowed after --packet-file begin');
 const agyPfCancel=spawnSync(process.execPath,[script,'cancel','--state',agyPfState,'--reason','cleanup'],{cwd:agyPfDir,encoding:'utf8',env:{...process.env,TMPDIR:dir}});
 assert.equal(agyPfCancel.status,0,agyPfCancel.stderr);
 assert.equal(existsSync(join(agyPfDir,'.craft-guide-packet.md')),false,'antigravity: cancel deletes .craft-guide-packet.md');
 // Claude format begin --packet-file allowed too
 const claudePfState=join(dir,'claude-pf-state.json');
 assert.ok(!blocked(guard({session_id:'claude-pf',cwd:dir,tool_name:'Bash',tool_input:{command:`node ${script} begin --state ${claudePfState} --packet-file`}},options)),'claude: begin --state ... --packet-file allowed');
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
 // Symlinked skill root detection: isGuide and attemptsGuide match across symlinked plugin directories.
 const linkedSkill=join(dir,'symlinked-skill-root');
 symlinkSync(skillRoot,linkedSkill);
 const linkedScript=join(linkedSkill,'scripts/craft-guide.mjs');
 const linkedState=join(dir,'linked-state.json');
 assert.ok(attemptsGuide(`node ${linkedScript} begin --state ${linkedState} | head -5`,dir,skillRoot),'attemptsGuide recognizes craft-guide.mjs through symlinked skill root');
 assert.ok(!blocked(guard({session_id:'sym-root-sess',cwd:dir,tool_name:'Bash',tool_input:{command:`node ${linkedScript} begin --state ${linkedState}`}},options)),'guard allows begin invoked via symlinked skill root');
 const symBegin=spawnSync(process.execPath,[linkedScript,'begin','--state',linkedState],{cwd:dir,encoding:'utf8',env:{...process.env,TMPDIR:dir}});
 assert.equal(symBegin.status,0,'craft-guide.mjs executes cleanly via symlinked skill root: '+symBegin.stderr);
 assert.ok(!blocked(guard({session_id:'sym-root-sess',cwd:dir,tool_name:'Bash',tool_input:{command:`node ${linkedScript} cancel --state ${linkedState} --reason 'done'`}},options)),'guard allows cancel via symlinked skill root');
 const symCancel=spawnSync(process.execPath,[linkedScript,'cancel','--state',linkedState,'--reason','done'],{cwd:dir,encoding:'utf8',env:{...process.env,TMPDIR:dir}});
 assert.equal(symCancel.status,0,symCancel.stderr);

 // Generic --no-guard mode works without host guard proof in any argument position
 const noGuardState=join(agyDir,'no-guard-state.json');
 const noGuardBegin=spawnSync(process.execPath,[script,'begin','--state',noGuardState,'--no-guard'],{cwd:agyDir,encoding:'utf8',env:{...process.env,TMPDIR:dir}});
 assert.equal(noGuardBegin.status,0,noGuardBegin.stderr);
 assert.ok(noGuardBegin.stdout.includes('--no-guard'),'no-guard mode propagates --no-guard in Next command');
 const noGuardStatusTrailing=spawnSync(process.execPath,[script,'status','--state',noGuardState,'--no-guard'],{cwd:agyDir,encoding:'utf8',env:{...process.env,TMPDIR:dir}});
 assert.equal(noGuardStatusTrailing.status,0,noGuardStatusTrailing.stderr);
 const noGuardLeadingEntry=spawnSync(process.execPath,[script,'--no-guard','entry','--id','nocturnal-tactile'],{cwd:agyDir,encoding:'utf8',env:{...process.env,TMPDIR:dir}});
 assert.equal(noGuardLeadingEntry.status,0,noGuardLeadingEntry.stderr);
 assert.match(noGuardLeadingEntry.stdout,/nocturnal-tactile/,'leading --no-guard entry --id direction succeeds');
 const noGuardCancel=spawnSync(process.execPath,[script,'cancel','--state',noGuardState,'--reason','test','--no-guard'],{cwd:agyDir,encoding:'utf8',env:{...process.env,TMPDIR:dir}});
 assert.equal(noGuardCancel.status,0,noGuardCancel.stderr);
 // B5: Fast 2-call guard flow across ALL host formats (Claude Code, Codex, Antigravity) with editorial-landing (~18-22 KB detail bundle).
 const edLandingPlanJson=JSON.stringify({regime:'editorial',visualPath:'direct',reason:'Fast 2-call editorial-landing test',tools:{generation:{status:'unavailable',evidence:'none'},viewing:{status:'available',evidence:'shot.mjs'}},visualContract:{source:'custom-spec',palette:'Walnut #12100E, ivory #F1EFEA, brass #B88D44',tonalPlan:'Nocturnal hero + warm paper editorial spread',typography:'Cormorant Garamond + Manrope',inspiredBy:'directions.md#nocturnal-tactile'},entryId:'editorial-landing',use:['library','tokens','inspection','preview']});
 for(const [hostName,makeEv,makeWriteEv,isOk] of [
  ['antigravity',
   (c,d)=>({conversationId:'fast-agy',cwd:d,hookEventName:'PreToolUse',toolCall:{id:'tc-f',name:'run_command',args:{CommandLine:c}}}),
   d=>({conversationId:'fast-agy',cwd:d,hookEventName:'PreToolUse',toolCall:{id:'tc-w',name:'write_file',args:{Path:join(d,'index.html'),Content:'<p>ok</p>'}}}),
   res=>res.decision==='allow'],
  ['claude',
   (c,d)=>({session_id:'fast-claude',cwd:d,tool_name:'Bash',tool_input:{command:c}}),
   d=>({session_id:'fast-claude',cwd:d,tool_name:'Write',tool_input:{file_path:join(d,'index.html'),content:'<p>ok</p>'}}),
   res=>!blocked(res)],
  ['codex',
   (c,d)=>({session_id:'fast-codex',hook_event_name:'PreToolUse',cwd:d,tool_name:'Bash',tool_input:{command:c}}),
   d=>({session_id:'fast-codex',hook_event_name:'PreToolUse',cwd:d,tool_name:'Bash',tool_input:{command:'echo ok > index.html'}}),
   res=>!blocked(res)],
 ]){
  const fastDir=mkdtempSync(join(dir,`fast-ack-${hostName}-`)),fastState=join(fastDir,'.craft-guide.json');
  assert.ok(isOk(guard(makeEv(`node ${script} begin --state ${fastState} --query 'chess club landing'`,fastDir),options)),`${hostName}: begin allowed`);
  const fastBegin=spawnSync(process.execPath,[script,'begin','--state',fastState,'--query','chess club landing'],{cwd:fastDir,encoding:'utf8',env:{...process.env,TMPDIR:dir}});
  assert.equal(fastBegin.status,0,`${hostName} begin: ${fastBegin.stderr}`);
  const fastPacket=readFileSync(join(fastDir,'.craft-guide-packet.md'),'utf8');
  const fastReceipt=fastPacket.match(/Receipt: ([0-9a-f-]+)/)?.[1];
  assert.ok(fastReceipt,`${hostName}: receipt present in packet file`);
  assert.ok(isOk(guard(makeEv(`node ${script} decide --state ${fastState} --ack-base ${fastReceipt} --json '${edLandingPlanJson}'`,fastDir),options)),`${hostName}: decide --ack-base allowed during reading phase`);
  const fastDecide=spawnSync(process.execPath,[script,'decide','--state',fastState,'--ack-base',fastReceipt,'--json',edLandingPlanJson],{cwd:fastDir,encoding:'utf8',env:{...process.env,TMPDIR:dir}});
  assert.equal(fastDecide.status,0,`${hostName} decide: ${fastDecide.stderr}`);
  assert.equal(JSON.parse(readFileSync(fastState,'utf8')).phase,'ready',`${hostName}: editorial-landing reaches phase=ready in exactly 2 calls`);
  assert.match(fastDecide.stdout,/READY\./,`${hostName}: 2-call decide prints READY.`);
  assert.ok(isOk(guard(makeWriteEv(fastDir),options)),`${hostName}: authoring unlocked immediately after 2-call READY`);
 }
 console.log('guard: pipelines, redirection, wrappers, premature writes, receipt reads, Codex packet shell reads, managed temp packets, symlinked skillRoot, route selection, printed Next and library reading in client event forms (Claude, Codex, Antigravity), --no-guard generic mode, unrelated work and session isolation passed');
}finally{rmSync(dir,{recursive:true,force:true});}
