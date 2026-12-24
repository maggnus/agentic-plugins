#!/usr/bin/env node
// Cooperative workflow guard, not a sandbox. Active only after guide begin.
import {readFileSync,writeFileSync,mkdirSync,existsSync,unlinkSync,realpathSync,lstatSync} from 'node:fs';
import {resolve,join,basename,dirname,isAbsolute,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {skillRoot,loadState} from '../skills/craft-design/scripts/craft-guide.mjs';
import {guardDirectory,issueInvocation,resolveGuidePath,expandHome,statelessPacketDirectory,STATELESS_PACKET_FILE_RE,isSecureManagedStat} from '../skills/craft-design/scripts/guide-runtime.mjs';

// Deliberately narrow: exactly one literal command, never shell expansion/code.
export function words(command) {
  if(typeof command!=='string')throw new Error('Expected a literal shell command.');
  const result=[];let word='',quote=null,started=false;
  for(let i=0;i<command.length;i++) {
    const c=command[i];
    if(quote) {
      if(c===quote){quote=null;continue;}
      if(quote==='"') {
        if(c==='$'||c==='`')throw new Error('No shell expansion in double quotes; use literal single quotes.');
        if(c==='\\') {
          const next=command[i+1];
          if(next==='"'||next==='\\'){word+=next;i++;continue;}
          if(next==='n'||next==='t'||next==='r'||next==='/'){word+='\\'+next;i++;continue;}
          if(next==='u'&&/^[0-9a-fA-F]{4}$/.test(command.slice(i+2,i+6))){word+='\\u'+command.slice(i+2,i+6);i+=5;continue;}
          throw new Error('Only \\", \\\\ and JSON escapes (\\n, \\t, \\r, \\/, \\uXXXX) are allowed in double quotes.');
        }
      }
      word+=c;continue;
    }
    if(c==='"'||c==="'"){quote=c;started=true;continue;}
    if(c==='\\'&&command[i+1]==="'"){word+="'";started=true;i++;continue;}
    if(/[|;&<>\n\r$`\\(){}*?[\]]/.test(c))throw new Error('No pipeline, redirection, chaining, expansion or wrapper around guide.');
    if(/\s/.test(c)){if(started){result.push(word);word='';started=false;}}else{word+=c;started=true;}
  }
  if(quote)throw new Error('Unclosed quote.');
  if(started)result.push(word);
  return result;
}
const isAntigravityEvent=event=>Boolean(event?.toolCall)||(typeof event?.conversationId==='string'&&!event?.session_id);
const looksLikeAntigravityRaw=raw=>typeof raw==='string'&&(/"toolCall"\s*:/.test(raw)||(/"conversationId"\s*:/.test(raw)&&!/"session_id"\s*:/.test(raw))||(/"(?:toolCall|conversationId)"/.test(raw)&&!/"session_id"/.test(raw)));
const makeDeny=isAgy=>reason=>isAgy
  ? {decision:'deny',reason:'craft-design: '+reason}
  : {hookSpecificOutput:{hookEventName:'PreToolUse',permissionDecision:'deny',permissionDecisionReason:'craft-design: '+reason}};
const makeAllow=isAgy=>isAgy?{decision:'allow'}:{};
const CHOOSE_TOOLS=/^(Read|Glob|Grep|ToolSearch|tool_search|list_tools|search_tools|AskUserQuestion|TodoWrite|read_file|view_file|view_file_outline|view_code_item|find_by_name|grep_search|list_dir|ask_question|update_steps|search_web|list_resources|read_resource)$/;
const READ_FILE_TOOLS=/^(Read|read_file|view_file)$/;
const READ_PATH_KEYS=['file_path','path','Path','AbsolutePath','absolute_path'];
const STEP_OUTPUT_RE=/\/\.system_generated\/steps\/[A-Za-z0-9][A-Za-z0-9_-]{0,127}\/output\.txt$/;
const SHELL_TOOLS=/^(Bash|shell|shell_command|exec_command|run_command|terminal)$/i;
const realpathOrResolve=p=>{try{return realpathSync(p);}catch{return resolve(p);}};
const isGuideScriptPath=(cwd,rawArg,root)=>{
  if(!rawArg)return false;
  return realpathOrResolve(resolveGuidePath(cwd,rawArg))===realpathOrResolve(join(root,'scripts/craft-guide.mjs'));
};

function extractReadTargetPath(input) {
  if(!input||typeof input!=='object'||Array.isArray(input))return null;
  let found=null;
  for(const key of READ_PATH_KEYS) {
    if(!(key in input)||input[key]===undefined||input[key]===null)continue;
    if(typeof input[key]!=='string')return null;
    const val=input[key].trim();
    if(!val)continue;
    if(found!==null&&found!==val)return null;
    found=val;
  }
  return found;
}

function canonicalizeNoSymlinkLeaf(resolved) {
  let leafStat=null;
  try{leafStat=lstatSync(resolved);}catch(err){if(err?.code!=='ENOENT')return null;}
  if(leafStat) {
    if(leafStat.isSymbolicLink()||!leafStat.isFile()||leafStat.nlink>1)return null;
    try{return {real:realpathSync(resolved),stat:leafStat};}catch{return null;}
  }
  let cur=dirname(resolved);
  const tail=[basename(resolved)];
  while(true) {
    let st=null;
    try{st=lstatSync(cur);}catch(err){
      if(err?.code!=='ENOENT')return null;
      const parent=dirname(cur);
      if(parent===cur)return null;
      tail.unshift(basename(cur));
      cur=parent;
      continue;
    }
    if(st.isSymbolicLink()) {
      let realCur;
      try{realCur=realpathSync(cur);}catch{return null;}
      let realSt;
      try{realSt=lstatSync(realCur);}catch{return null;}
      if(!realSt.isDirectory())return null;
      return {real:join(realCur,...tail),stat:null};
    }
    if(!st.isDirectory())return null;
    try{return {real:join(realpathSync(cur),...tail),stat:null};}catch{return null;}
  }
}

function hasSymlinkStepSegment(resolved) {
  let cur=dirname(resolved);
  for(let depth=0;depth<3;depth++) {
    try{if(lstatSync(cur).isSymbolicLink())return true;}catch(err){if(err?.code!=='ENOENT')return true;}
    const parent=dirname(cur);
    if(parent===cur)break;
    cur=parent;
  }
  return false;
}

function isManagedStatelessPacketFile(resolved,real,stat) {
  const leaf=basename(resolved);
  if(!STATELESS_PACKET_FILE_RE.test(leaf)||basename(real)!==leaf)return false;
  if(!stat||!isSecureManagedStat(stat))return false;
  const managedDirRaw=statelessPacketDirectory();
  try {
    const dirSt=lstatSync(managedDirRaw);
    if(!isSecureManagedStat(dirSt,{isDir:true}))return false;
  } catch {
    return false;
  }
  const managedDirReal=realpathOrResolve(managedDirRaw);
  if(dirname(real)!==managedDirReal)return false;
  try {
    const parentSt=lstatSync(dirname(resolved));
    if(!isSecureManagedStat(parentSt,{isDir:true}))return false;
  } catch {
    return false;
  }
  return true;
}

function classifyAllowedPacketPath(rawPath,cwd,root,activeState,{allowStepOutput=false}={}) {
  if(!rawPath||rawPath.includes('\0'))return false;
  const rawNorm=rawPath.replaceAll('\\','/');
  if(rawNorm.split('/').includes('..'))return false;
  const resolved=resolveGuidePath(cwd,rawPath);
  const canon=canonicalizeNoSymlinkLeaf(resolved);
  if(!canon)return false;
  const {real,stat}=canon;
  const rootReal=realpathOrResolve(root);
  const libReal=realpathOrResolve(join(root,'library'));
  const stateReal=realpathOrResolve(activeState);
  const dirPrefix=p=>p.endsWith(sep)?p:p+sep;
  const isInside=(target,dir)=>target===dir||target.startsWith(dirPrefix(dir));
  if(isInside(real,rootReal)||isInside(real,libReal)||real===stateReal)return false;
  if(stat) {
    try {
      const stateStat=lstatSync(stateReal);
      if(stat.dev===stateStat.dev&&stat.ino===stateStat.ino)return false;
    } catch {}
  }
  const expectedPacketReal=join(dirname(stateReal),'.craft-guide-packet.md');
  if(basename(resolved)==='.craft-guide-packet.md'&&real===expectedPacketReal)return true;
  if(isManagedStatelessPacketFile(resolved,real,stat))return true;
  if(allowStepOutput&&isAbsolute(expandHome(rawPath))) {
    const normResolved=resolved.replaceAll('\\','/');
    const normReal=real.replaceAll('\\','/');
    if(STEP_OUTPUT_RE.test(normResolved)&&STEP_OUTPUT_RE.test(normReal)&&!hasSymlinkStepSegment(resolved))return true;
  }
  return false;
}

// Narrow read-only exception during reading/choose phases: allow read_file/Read/view_file ONLY
// on the active .craft-guide-packet.md, managed stateless packet files, or Antigravity step output.txt.
export function isAllowedGuideReadTool(toolName,input,cwd,root,activeState) {
  if(!READ_FILE_TOOLS.test(toolName)||!activeState)return false;
  const rawPath=extractReadTargetPath(input);
  return classifyAllowedPacketPath(rawPath,cwd,root,activeState,{allowStepOutput:true});
}

// Codex CLI compatibility during reading/choose: allow safe single-file cat/head/tail/sed -n
// ONLY on active .craft-guide-packet.md or managed stateless packet files under tmpdir/craft-guide-packets.
export function isAllowedPacketShellRead(argv,cwd,root,activeState) {
  if(!Array.isArray(argv)||argv.length<2||!activeState)return false;
  if(!/^(\/(?:usr\/(?:local\/)?|opt\/homebrew\/)?bin\/)?(cat|head|tail|sed)$/.test(argv[0]))return false;
  const cmd=basename(argv[0]);
  const rest=argv.slice(1);
  const files=[];
  if(cmd==='cat') {
    let endOpts=false;
    for(const a of rest) {
      if(!endOpts&&a==='--'){endOpts=true;continue;}
      if(!endOpts&&a.startsWith('-')&&a.length>1) {
        if(/^-[nbsvetuAET]+$/.test(a)||['--number','--number-nonblank','--squeeze-blank','--show-ends','--show-tabs','--show-nonprinting','--show-all'].includes(a))continue;
        return false;
      }
      files.push(a);
    }
  } else if(cmd==='head'||cmd==='tail') {
    let endOpts=false;
    const isCount=v=>typeof v==='string'&&/^[+-]?\d+[bkmKMGTPEZY]?$/.test(v);
    for(let i=0;i<rest.length;i++) {
      const a=rest[i];
      if(!endOpts&&a==='--'){endOpts=true;continue;}
      if(!endOpts&&a.startsWith('-')&&a.length>1) {
        if(a==='-q'||a==='--quiet'||a==='--silent')continue;
        if(/^-\d+$/.test(a))continue;
        if(a==='-n'||a==='-c'||a==='--lines'||a==='--bytes') {
          const v=rest[++i];
          if(!isCount(v))return false;
          continue;
        }
        if(/^-(?:n|c)[+-]?\d+[bkmKMGTPEZY]?$/.test(a))continue;
        if(/^--(?:lines|bytes)=[+-]?\d+[bkmKMGTPEZY]?$/.test(a))continue;
        return false;
      }
      files.push(a);
    }
  } else if(cmd==='sed') {
    let hasQuiet=false,endOpts=false;
    const exprs=[];
    for(let i=0;i<rest.length;i++) {
      const a=rest[i];
      if(!endOpts&&a==='--'){endOpts=true;continue;}
      if(!endOpts&&a.startsWith('-')&&a.length>1) {
        if(a==='-n'||a==='--quiet'||a==='--silent'){hasQuiet=true;continue;}
        if(a==='-e'||a==='--expression'){const v=rest[++i];if(v===undefined)return false;exprs.push(v);continue;}
        if(a.startsWith('--expression=')){exprs.push(a.slice('--expression='.length));continue;}
        return false;
      }
      if(!exprs.length)exprs.push(a);else files.push(a);
    }
    if(!hasQuiet||!exprs.length||!exprs.every(isSafeSedPrintExpr))return false;
  } else {
    return false;
  }
  if(files.length!==1||files[0]==='-')return false;
  return classifyAllowedPacketPath(files[0],cwd,root,activeState,{allowStepOutput:false});
}
const isSafeSedPrintExpr=expr=>{
  if(typeof expr!=='string'||!expr.trim())return false;
  const parts=expr.split(';').map(s=>s.trim()).filter(Boolean);
  return parts.length>0&&parts.every(p=>/^(?:(?:\d+|\$)(?:\s*,\s*(?:\d+|\$))?\s*)?p$/.test(p));
};
// Safe single read-only project inspection commands allowed in choose phase
// (e.g. Codex reading a forgotten brand file without cancelling preparation).
// Library paths still go through craft-guide.mjs read; state files stay off-limits.
export function isSafeReadOnlyCommand(argv,cwd,root,activeState=null) {
  if(!Array.isArray(argv)||!argv.length)return false;
  if(!/^(\/(?:usr\/(?:local\/)?|opt\/homebrew\/)?bin\/)?(cat|head|tail|ls|rg|grep|wc|sed)$/.test(argv[0]))return false;
  const cmd=basename(argv[0]);
  const libDir=realpathOrResolve(join(root,'library'));
  const stateReal=activeState?realpathOrResolve(activeState):null;
  const dirPrefix=p=>p.endsWith(sep)?p:p+sep;
  const isInside=(target,dir)=>target===dir||target.startsWith(dirPrefix(dir));
  const isProtected=(raw,includeAncestors=false)=>{
    const abs=realpathOrResolve(resolveGuidePath(cwd,raw));
    if(isInside(abs,libDir))return true;
    if(stateReal&&abs===stateReal)return true;
    if(includeAncestors) {
      if(isInside(libDir,abs))return true;
      if(stateReal&&isInside(stateReal,abs))return true;
    }
    return false;
  };
  const isProtectedTree=raw=>isProtected(raw,true);
  const rest=argv.slice(1);
  if(cmd==='sed') {
    let hasQuiet=false,endOpts=false;
    const exprs=[],files=[];
    for(let i=0;i<rest.length;i++) {
      const a=rest[i];
      if(!endOpts&&a==='--'){endOpts=true;continue;}
      if(!endOpts&&a.startsWith('-')&&a.length>1) {
        if(a==='-n'||a==='--quiet'||a==='--silent'){hasQuiet=true;continue;}
        if(a==='-e'||a==='--expression'){const v=rest[++i];if(v===undefined)return false;exprs.push(v);continue;}
        if(a.startsWith('--expression=')){exprs.push(a.slice('--expression='.length));continue;}
        return false;
      }
      if(!exprs.length)exprs.push(a);else files.push(a);
    }
    return hasQuiet&&exprs.length>0&&exprs.every(isSafeSedPrintExpr)&&files.length>0&&!files.some(isProtected);
  }
  if(cmd==='cat'||cmd==='wc') {
    let endOpts=false;const files=[];
    for(const a of rest) {
      if(!endOpts&&a==='--'){endOpts=true;continue;}
      if(!endOpts&&a.startsWith('-')&&a.length>1) {
        if(cmd==='wc'&&/^--files0-from(?:=|$)/.test(a))return false;
        continue;
      }
      files.push(a);
    }
    return files.length>0&&!files.some(isProtected);
  }
  if(cmd==='head'||cmd==='tail') {
    let endOpts=false;const files=[];
    for(let i=0;i<rest.length;i++) {
      const a=rest[i];
      if(!endOpts&&a==='--'){endOpts=true;continue;}
      if(!endOpts&&a.startsWith('-')&&a.length>1) {
        if(cmd==='tail'&&(/^--(?:follow|pid)(?:=|$)/.test(a)||(!a.startsWith('--')&&/[fF]/.test(a))))return false;
        if(['-n','-c','--lines','--bytes'].includes(a)){if(rest[++i]===undefined)return false;continue;}
        continue;
      }
      files.push(a);
    }
    return files.length>0&&!files.some(isProtected);
  }
  if(cmd==='ls') {
    let endOpts=false;const paths=[];
    for(const a of rest) {
      if(!endOpts&&a==='--'){endOpts=true;continue;}
      if(!endOpts&&a.startsWith('-')&&a.length>1)continue;
      paths.push(a);
    }
    return paths.length? !paths.some(isProtectedTree) : !isProtectedTree('.');
  }
  if(cmd==='rg') {
    let endOpts=false,hasPatternFlag=false,filesOnly=false;
    const pos=[];
    const longValFlags=new Set([
      '--regexp','--glob','--iglob','--type','--type-not','--max-count',
      '--after-context','--before-context','--context','--max-depth','--color',
      '--sort','--sortr','--max-columns','--encoding','--replace','--threads',
      '--context-separator','--field-context-separator','--field-match-separator',
      '--max-filesize','--path-separator','--type-add','--type-clear',
    ]);
    const shortValFlags=new Set(['A','B','C','E','g','j','m','M','r','t','T','d']);
    for(let i=0;i<rest.length;i++) {
      const a=rest[i];
      if(!endOpts&&a==='--'){endOpts=true;continue;}
      if(!endOpts&&a.startsWith('-')&&a.length>1) {
        if(a.startsWith('--')) {
          if(/^--(?:pre|pre-glob|hostname-bin|file|search-zip|ignore-file|ignore-file-case-insensitive)(?:=|$)/.test(a))return false;
          if(a==='--regexp'||a.startsWith('--regexp='))hasPatternFlag=true;
          if(a==='--files')filesOnly=true;
          if(longValFlags.has(a)){if(rest[++i]===undefined)return false;}
          continue;
        }
        for(let j=1;j<a.length;j++) {
          const ch=a[j];
          if(ch==='f'||ch==='z')return false;
          if(ch==='e') {
            hasPatternFlag=true;
            if(j===a.length-1&&rest[++i]===undefined)return false;
            break;
          }
          if(shortValFlags.has(ch)) {
            if(j===a.length-1&&rest[++i]===undefined)return false;
            break;
          }
        }
        continue;
      }
      pos.push(a);
    }
    if(!hasPatternFlag&&!filesOnly&&pos.length===0)return false;
    const paths=(hasPatternFlag||filesOnly)?pos:pos.slice(1);
    return paths.length? !paths.some(isProtectedTree) : !isProtectedTree('.');
  }
  if(cmd==='grep') {
    let endOpts=false,hasPatternFlag=false,recursive=false;
    const pos=[];
    const longValFlags=new Set([
      '--regexp','--max-count','--after-context','--before-context',
      '--include','--exclude','--exclude-dir','--label','--devices',
      '--directories','--binary-files','--group-separator',
    ]);
    const shortValFlags=new Set(['m','A','B','C','D','d']);
    for(let i=0;i<rest.length;i++) {
      const a=rest[i];
      if(!endOpts&&a==='--'){endOpts=true;continue;}
      if(!endOpts&&a.startsWith('-')&&a.length>1) {
        if(a.startsWith('--')) {
          if(/^--(?:file|exclude-from)(?:=|$)/.test(a))return false;
          if(a==='--regexp'||a.startsWith('--regexp='))hasPatternFlag=true;
          if(a==='--recursive'||a==='--dereference-recursive')recursive=true;
          if(longValFlags.has(a)){if(rest[++i]===undefined)return false;}
          continue;
        }
        for(let j=1;j<a.length;j++) {
          const ch=a[j];
          if(ch==='f')return false;
          if(ch==='e') {
            hasPatternFlag=true;
            if(j===a.length-1&&rest[++i]===undefined)return false;
            break;
          }
          if(ch==='r'||ch==='R'){recursive=true;continue;}
          if(shortValFlags.has(ch)) {
            if(j===a.length-1&&rest[++i]===undefined)return false;
            break;
          }
        }
        continue;
      }
      pos.push(a);
    }
    if(!hasPatternFlag&&pos.length===0)return false;
    const paths=hasPatternFlag?pos:pos.slice(1);
    if(!paths.length)return recursive&&!isProtectedTree('.');
    return !paths.some(isProtectedTree);
  }
  return false;
}
// Recognize literal command positions, not examples embedded in printf/grep or
// heredoc bodies. This is intentionally not a shell interpreter. The CLI also
// refuses any invocation the host cannot recognize and observe.
export function attemptsGuide(command,cwd,root,depth=0) {
  if(typeof command!=='string' || depth>2)return false;
  const segments=[];let segment='',quote=null;
  for(let i=0;i<command.length;i++) {
    const c=command[i];
    if(quote){segment+=c;if(c===quote)quote=null;else if(c==='\\' && quote==='"')segment+=command[++i]??'';continue;}
    if(c==='"'||c==="'"){quote=c;segment+=c;continue;}
    if(c==='\\'){segment+=c+(command[++i]??'');continue;}
    if(c==='#' && (!segment || /\s$/.test(segment))){while(i<command.length && command[i]!=='\n')i++;segments.push(segment);segment='';continue;}
    if(c==='<' && command[i+1]==='<'){segments.push(segment);segment='';break;}
    if(c==='<' || c==='>') {
      segment=segment.replace(/(^|\s)\d+$/,'$1');
      if(command[i+1]===c)i++;
      if(command[i+1]==='&')i++;
      while(/\s/.test(command[i+1]??'') && !/[\n\r]/.test(command[i+1]))i++;
      let targetQuote=null;
      while(i+1<command.length) {
        const next=command[i+1];
        if(targetQuote){i++;if(next===targetQuote)targetQuote=null;else if(next==='\\' && targetQuote==='"')i++;continue;}
        if(next==='"'||next==="'"){targetQuote=next;i++;continue;}
        if(next==='\\'){i+=2;continue;}
        if(/[\s;&|<>]/.test(next))break;
        i++;
      }
      segment+=' ';continue;
    }
    if(/[;&|\n\r]/.test(c)){segments.push(segment);segment='';continue;}
    segment+=c;
  }
  if(segment)segments.push(segment);
  let directory=cwd;
  for(const piece of segments) {
    let args;try{args=words(piece);}catch{continue;}
    if(args[0]==='cd' && args.length===2){directory=resolveGuidePath(directory,args[1]);continue;}
    if(basename(args[0]??'')==='node' && isGuideScriptPath(directory,args[1]??'',root)) {
      const verb=args[2]==='--no-guard'?args[3]:args[2];
      if(['begin','next','status','decide','cancel'].includes(verb))return true;
    }
    if(['sh','bash','zsh'].includes(basename(args[0]??'')) && ['-c','-lc'].includes(args[1]) && args.length===3 && attemptsGuide(args[2],directory,root,depth+1))return true;
  }
  return false;
}
export function guard(event,{root=skillRoot,data=guardDirectory()}={}) {
  const isAgy=isAntigravityEvent(event);
  const deny=makeDeny(isAgy),allow=makeAllow(isAgy);
  const input=event.tool_input??event.toolCall?.args??{},command=input.command??input.cmd??input.CommandLine;
  const session=event.session_id??event.conversationId;
  const toolName=event.tool_name??event.toolCall?.name??'';
  if(typeof session!=='string'||!session)return typeof command==='string'&&command.includes('craft-guide.mjs')?deny('No session id; guarded delivery is unavailable.'):allow;
  const registry=join(data,'guide-'+createHash('sha256').update(session).digest('hex')+'.json');
  const clearRegistry=()=>{try{if(existsSync(registry))unlinkSync(registry);}catch{}};
  let active=null,activeCorrupt=false;
  if(existsSync(registry)) {
    try {
      const parsed=JSON.parse(readFileSync(registry,'utf8'));
      if(parsed&&typeof parsed==='object'&&!Array.isArray(parsed))active=parsed;
      else activeCorrupt=true;
    } catch {
      activeCorrupt=true;
    }
  }
  const cwd=resolveGuidePath(event.cwd??process.cwd(),input.cwd??input.workdir??input.Cwd??'.');
  if(active?.state) {
    try {
      if(['ready','cancelled'].includes(loadState(active.state).state.phase)) {
        clearRegistry();
        active=null;
      }
    } catch {}
  }
  const markPending=()=>{
    mkdirSync(data,{recursive:true,mode:0o700});
    active={pendingStart:true,root};
    writeFileSync(registry,JSON.stringify(active),{mode:0o600});
  };
  let argv=null,parseError=null;
  if(typeof command==='string' && (command.includes('craft-guide.mjs') || active || activeCorrupt)) {
    try{argv=words(command);}catch(error){parseError=error;}
  }
  if(parseError) {
    const attempted=!active&&!activeCorrupt&&attemptsGuide(command,cwd,root);
    if(attempted)markPending();
    const prefix=command.match(/(?:^|[;&]\s*)\s*['"]?[^\s'"]*node['"]?\s+['"]?([^\s'"]*guide\.mjs)/);
    const targetsGuide=prefix && isGuideScriptPath(cwd,prefix[1],root);
    if(active || activeCorrupt || targetsGuide)return deny(parseError.message+' Run the printed guide command alone.');
    return allow;
  }
  const isGuide=argv && basename(argv[0]??'')==='node' && isGuideScriptPath(cwd,argv[1]??'',root);
  if(isGuide) {
    if(argv.includes('--no-guard'))return deny('--no-guard cannot be used when the host guard is active.');
    const verb=argv[2],i=argv.indexOf('--state'),state=i>=0&&argv[i+1]&&!argv[i+1].startsWith('--')?resolveGuidePath(cwd,argv[i+1]):null;
    if(!['begin','next','status','decide','catalog','entry','read','cancel','--help'].includes(verb))return deny('Unsupported guide command.');
    if(verb==='cancel') {
      const rest=argv.slice(3),values={};
      for(let n=0;n<rest.length;n+=2) {
        const flag=rest[n],value=rest[n+1];
        if(!['--state','--reason'].includes(flag) || flag in values || !value?.trim() || value.startsWith('--'))return deny('Cancellation requires exactly --state FILE --reason TEXT.');
        values[flag]=value;
      }
      if(!values['--state'] || !values['--reason'])return deny('Cancellation requires exactly --state FILE --reason TEXT.');
      if(!activeCorrupt && active?.state && (!state || state!==resolve(active.state)))return deny('Cannot cancel another active state: '+active.state);
      clearRegistry();
      issueInvocation(root,cwd,argv.slice(2),data);return allow;
    }
    if(activeCorrupt && verb!=='--help')return deny('Guard registry is corrupted. Run node '+join(root,'scripts/craft-guide.mjs')+' cancel --state FILE --reason TEXT to clear it.');
    if(verb!=='--help' && i>=0 && !state)return deny('--state requires a file path.');
    if(verb!=='--help' && argv.includes('--packet-file') && !state)return deny('--packet-file requires --state FILE.');
    if(verb!=='--help' && argv.includes('--packet-file') && argv.includes('--inline'))return deny('Cannot combine --inline and --packet-file.');
    if(verb==='begin') {
      if(!state)return deny('begin requires --state.');
      mkdirSync(data,{recursive:true,mode:0o700});writeFileSync(registry,JSON.stringify({state,root}),{mode:0o600});
      issueInvocation(root,cwd,argv.slice(2),data);return allow;
    }
    if(verb==='status' && !active) {
      if(state && existsSync(state)) {
        try {
          const loaded=loadState(state).state;
          if(!['ready','cancelled'].includes(loaded.phase)) {
            mkdirSync(data,{recursive:true,mode:0o700});
            writeFileSync(registry,JSON.stringify({state,root}),{mode:0o600});
          }
        } catch {}
        issueInvocation(root,cwd,argv.slice(2),data);return allow;
      }
      markPending();
      return deny('Start preparation with a standalone node '+join(root,'scripts/craft-guide.mjs')+' begin --state FILE.');
    }
    if(!active && ['next','decide'].includes(verb)) {
      markPending();
      return deny('Start preparation with a standalone node '+join(root,'scripts/craft-guide.mjs')+' begin --state FILE.');
    }
    if(active?.pendingStart && verb!=='--help')return deny('Start preparation with a standalone node '+join(root,'scripts/craft-guide.mjs')+' begin --state FILE.');
    if(active && !['catalog','entry','read','cancel','--help'].includes(verb) && state!==active.state)return deny('Use the active state: '+active.state);
    if(active?.state && ['catalog','entry','read'].includes(verb) && state && state!==active.state)return deny('Use the active state: '+active.state);
    issueInvocation(root,cwd,argv.slice(2),data);return allow;
  }
  if(activeCorrupt)return deny('Guard registry is corrupted. Run node '+join(root,'scripts/craft-guide.mjs')+' cancel --state FILE --reason TEXT to clear it.');
  // A malformed first invocation still signals an active preparation attempt.
  // Do not let a failed compound start silently turn into unprepared authoring.
  if(!active && attemptsGuide(command,cwd,root)) {
    markPending();
    return deny('Preparation has not started successfully. Run the standalone craft-guide.mjs begin command; cancel --state FILE --reason TEXT releases this task if it was explicitly cancelled.');
  }
  if(!active)return allow;
  if(active.pendingStart)return deny('Preparation has not started successfully. Run the standalone craft-guide.mjs begin command; cancel --state FILE --reason TEXT releases this task if it was explicitly cancelled.');
  if(!existsSync(active.state))return deny('Guide start did not finish. Retry the plain guide begin command with --state '+active.state);
  let state;
  try{state=loadState(active.state).state;}catch(error){return deny(error.message);}
  if(state.phase==='ready'||state.phase==='cancelled'){clearRegistry();return allow;}
  if(state.phase==='reading'||state.phase==='choose') {
    if(isAllowedGuideReadTool(toolName,input,cwd,root,active.state))return allow;
    if(argv && (SHELL_TOOLS.test(toolName) || (!toolName && typeof command==='string')) && isAllowedPacketShellRead(argv,cwd,root,active.state))return allow;
  }
  // During route selection the author may inspect entries, read project brand files and discover tools.
  // Shell writes and arbitrary execution stay blocked; use decide --json.
  if(state.phase==='choose') {
    if(CHOOSE_TOOLS.test(toolName))return allow;
    if(argv && (SHELL_TOOLS.test(toolName) || (!toolName && typeof command==='string')) && isSafeReadOnlyCommand(argv,cwd,root,active.state))return allow;
  }
  return deny(`Instructions are incomplete (${state.phase}). Run node ${join(root,'scripts/craft-guide.mjs')} status --state ${active.state} alone, then its next command. At BASE COMPLETE use catalog, entry and read for library files, then decide --json. Do not shorten output or start authoring.`);
}
if(process.argv[1]&&realpathOrResolve(process.argv[1])===realpathOrResolve(fileURLToPath(import.meta.url))) {
  let raw='';
  try{raw=readFileSync(0,'utf8');console.log(JSON.stringify(guard(JSON.parse(raw))));}
  catch(error){
    let isAgy=false;
    try{isAgy=isAntigravityEvent(JSON.parse(raw));}catch{isAgy=looksLikeAntigravityRaw(raw);}
    console.log(JSON.stringify(makeDeny(isAgy)('Workflow guard failed: '+error.message+'. No readiness claim can be made.')));
  }
}
