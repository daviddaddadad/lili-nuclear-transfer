/* The model, engine and recordings stay on this device. */
function createLessonVoice() {
  const Context = window.AudioContext || window.webkitAudioContext;
  const Offline = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  const systemRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  const supportsModel = typeof Worker !== 'undefined' && typeof WebAssembly !== 'undefined';
  const maxSeconds = 30;
  let engine, loading, runningJob, current, counter = 0, idleTimer;

  function binary(id) {
    const encoded = document.getElementById(id).textContent.trim();
    if (Uint8Array.fromBase64) return Uint8Array.fromBase64(encoded);
    const size = Math.floor(encoded.length * .75) - (encoded.endsWith('==') ? 2 : encoded.endsWith('=') ? 1 : 0);
    const result = new Uint8Array(size);
    for (let offset = 0; offset < encoded.length; offset += 65536) {
      const chunk = atob(encoded.slice(offset, offset + 65536));
      for (let j=0; j<chunk.length; j++) result[(offset / 4) * 3 + j] = chunk.charCodeAt(j);
    }
    return result;
  }
  function releaseEngine() {
    clearTimeout(idleTimer);
    engine?.terminate(); engine = null; loading = null;
    if (runningJob) { runningJob.reject(Error('recognition')); runningJob = null; }
  }
  function idleRelease() { clearTimeout(idleTimer); idleTimer = setTimeout(releaseEngine,120000); }
  async function getEngine() {
    clearTimeout(idleTimer);
    if (loading) return loading;
    const embedded = document.getElementById('speech-worker');
    if (embedded) {
      const url = URL.createObjectURL(new Blob([embedded.textContent], {type:'application/javascript'}));
      try { engine = new Worker(url); } finally { URL.revokeObjectURL(url); }
    } else {
      engine = new Worker(new URL('speech/worker.js', document.baseURI));
    }
    const worker = engine;
    loading = new Promise((resolve,reject) => {
      const fail = () => { clearTimeout(timer); releaseEngine(); reject(Error('recognition')); };
      const timer = setTimeout(fail,embedded ? 60000 : 240000);
      worker.onerror = fail;
      worker.onmessage = ({data}) => {
        if (data.type === 'loaded') { clearTimeout(timer); resolve(worker); }
        else if (data.type === 'error') fail();
        else if (data.type === 'text' && runningJob?.id === data.id) {
          const job = runningJob; runningJob = null; job.resolve(data.text);
        }
      };
      try {
        if (embedded) {
          const wasm = binary('speech-wasm'), model = binary('speech-model');
          worker.postMessage({type:'load', wasm:wasm.buffer, archive:model.buffer},[wasm.buffer,model.buffer]);
        } else {
          worker.postMessage({type:'load'});
        }
      } catch { fail(); }
    });
    try { return await loading; } catch (err) { loading = null; throw err; }
  }
  async function recognize(samples, session) {
    const worker = await getEngine();
    if (current !== session) { if (!current) idleRelease(); return ''; }
    if (runningJob) releaseEngine();
    if (worker !== engine) return recognize(samples, session);
    return new Promise((resolve,reject) => {
      const id = ++counter;
      const timer = setTimeout(releaseEngine,60000);
      runningJob = {id, resolve:value => {clearTimeout(timer); idleRelease(); resolve(value);},
        reject:error => {clearTimeout(timer); reject(error);}};
      worker.postMessage({type:'transcribe',id,samples},[samples.buffer]);
    });
  }

  // A recorder commonly delivers 44.1 or 48 kHz. Average each source interval
  // before passing 16 kHz mono PCM to the Mandarin acoustic model.
  function resample(input, rate) {
    if (rate === 16000) return input;
    const ratio = rate / 16000, result = new Float32Array(Math.round(input.length / ratio));
    for (let i=0; i<result.length; i++) {
      const start = i*ratio, end = Math.min(input.length, (i+1)*ratio);
      let sum = 0;
      for (let j=Math.floor(start); j<end; j++) sum += input[j]*(Math.min(j+1,end)-Math.max(j,start));
      result[i] = sum / Math.max(.00001,end-start);
    }
    return result;
  }
  function readPcmWav(buffer) {
    const v = new DataView(buffer);
    const tag = offset => String.fromCharCode(...new Uint8Array(buffer,offset,4));
    if (v.byteLength < 44 || tag(0) !== 'RIFF' || tag(8) !== 'WAVE') return null;
    let channels, rate;
    for (let p=12; p+8<=v.byteLength;) {
      const name=tag(p), length=v.getUint32(p+4,true), start=p+8;
      if (start+length>v.byteLength) return null;
      if (name==='fmt ' && length>=16) {
        if (v.getUint16(start,true)!==1 || v.getUint16(start+14,true)!==16) return null;
        channels=v.getUint16(start+2,true); rate=v.getUint32(start+4,true);
      }
      if (name==='data' && channels && rate) {
        const count=Math.floor(length/(channels*2));
        if(count>rate*maxSeconds) throw Error('duration');
        const samples=new Float32Array(count);
        for(let i=0;i<count;i++) {
          let sum=0; for(let c=0;c<channels;c++) sum+=v.getInt16(start+2*(i*channels+c),true);
          samples[i]=sum/(32768*channels);
        }
        return resample(samples,rate);
      }
      p=start+length+(length%2);
    }
    return null;
  }
  async function readRecording(file) {
    if (file.size > 16*1024*1024) throw Error('duration');
    const bytes = await file.arrayBuffer();
    const wav = readPcmWav(bytes);
    if (wav) return wav;
    if (!Offline && !Context) throw Error('format');
    const ctx = Offline ? new Offline(1,1,16000) : new Context();
    try {
      const clip = await ctx.decodeAudioData(bytes);
      if (clip.duration>maxSeconds) throw Error('duration');
      const mono = new Float32Array(clip.length);
      for(let ch=0;ch<clip.numberOfChannels;ch++) {
        const src=clip.getChannelData(ch);
        for(let i=0;i<mono.length;i++) mono[i]+=src[i]/clip.numberOfChannels;
      }
      return resample(mono,clip.sampleRate);
    } finally { if (!Offline) ctx.close().catch(()=>{}); }
  }
  function closeCapture(s) {
    clearTimeout(s.timer);
    if(s.node) { s.node.onaudioprocess = null; s.node.disconnect(); }
    s.source?.disconnect(); s.stream?.getTracks().forEach(t=>t.stop());
    if(s.context && s.context.state !== 'closed') s.context.close().catch(()=>{});
    s.context = s.stream = s.source = s.node = null;
    if(s.native) { s.native.onend=s.native.onerror=s.native.onresult=null; try{s.native.abort();}catch{} s.native=null; }
  }
  function cancel() {
    const s=current; current=null;
    if(s){closeCapture(s); s.reset(); if(runningJob)releaseEngine(); else if(engine)idleRelease();}
  }
  function wire(button,input,status,stopNarration) {
    const submit=document.getElementById('submit-question'), example=document.getElementById('use-example');
    const label=button.querySelector('span:last-child');
    const hasCapture=Boolean(Context && supportsModel && navigator.mediaDevices?.getUserMedia && window.isSecureContext);
    const hasNative=Boolean(systemRecognition && window.isSecureContext);
    const hasMic=hasCapture || hasNative;
    const hint=hasCapture?'允许麦克风后说出问题，说完点“说完了”。中文在本机识别。':'此浏览器将使用系统语音服务，可能需要联网。说完点“说完了”。';
    const keyboard=document.createElement('button');
    keyboard.type='button'; keyboard.className='text-button'; keyboard.textContent='用键盘听写'; keyboard.id='voice-keyboard';
    const audioFile=document.createElement('input');
    audioFile.type='file'; audioFile.accept='audio/*,.wav,.m4a,.mp3,.webm'; audioFile.hidden=true;
    const pick=document.createElement('button');
    pick.type='button'; pick.className='text-button'; pick.textContent='识别已有录音'; pick.id='voice-import';
    const alternatives=document.createElement('div'); alternatives.className='voice-alternatives';
    if(hasMic)alternatives.append(keyboard);
    if(supportsModel)alternatives.append(pick,audioFile);
    status.after(alternatives);
    status.setAttribute('role','status');
    status.textContent=hasMic?hint:'此处无法直接调用麦克风。可以用键盘听写，或选择一段已有录音。';
    const initialLabel=hasMic?'语音提问':'用键盘听写';
    label.textContent=initialLabel;
    function keyboardInput() {
      cancel(); stopNarration(); input.focus();
      status.textContent=/iPad|iPhone|Macintosh/.test(navigator.userAgent)
        ? '点系统键盘上的麦克风说话。若没有麦克风，可在“设置 → 通用 → 键盘”启用听写。'
        : '点输入法键盘上的麦克风说话，文字出现后点“请栗栗回答”。';
    }
    keyboard.onclick=keyboardInput;
    pick.onclick=()=>{audioFile.value=''; audioFile.click();};
    function startSession() {
      cancel(); stopNarration(); clearTimeout(idleTimer);
      const s={phase:'request',chunks:[],count:0,reset(){
        label.textContent=initialLabel; button.classList.remove('listening'); button.setAttribute('aria-pressed','false');
        input.readOnly=false; submit.disabled=example.disabled=false; pick.disabled=false;
        if(input.isConnected)status.textContent=hasMic?hint:'可以使用键盘听写或选择一段录音。';
      }};
      current=s; input.readOnly=true; submit.disabled=example.disabled=pick.disabled=true;
      return s;
    }
    function done(s,text,message) {
      if(current!==s)return;
      cancel();
      if(text){input.value=text.slice(0,input.maxLength);input.dispatchEvent(new Event('input',{bubbles:true}));}
      status.textContent=message;
    }
    async function decode(s,samples) {
      if(current!==s)return;
      s.phase='decoding'; label.textContent='取消识别'; status.textContent='正在本机识别中文，首次使用需要准备语音模型…';
      let power=0; for(const value of samples) power+=value*value;
      if(!samples.length || Math.sqrt(power/samples.length)<.0003){done(s,'','没有听到声音。请靠近麦克风重试。');return;}
      try {
        let text=await recognize(samples,s);
        // Fix two common homophones only where the biological term is unambiguous.
        text=text.replace(/以分化的(?=(?:动物|体|肠上皮)?细胞)/g,'已分化的')
          .replace(/(表现出?|具有|体现)全能行/g,'$1全能性');
        done(s,text,text?'识别完成，可以改字，再点“请栗栗回答”。':'没有听清，请靠近麦克风再说一次。');
      } catch {done(s,'','本机语音识别暂时不可用。可以重试或使用键盘听写。');}
    }
    async function finish(s) {
      if (s!==current || s.phase!=='recording') return;
      if(s.native){
        s.phase='finishing';label.textContent='取消识别';clearTimeout(s.timer);
        s.timer=setTimeout(()=>done(s,'','系统语音服务没有返回结果，请重试或使用键盘听写。'),10000);
        try{s.native.stop();}catch{cancel();}return;
      }
      const rate=s.context.sampleRate;
      closeCapture(s);
      const pcm=new Float32Array(s.count);
      let offset=0;for(const chunk of s.chunks){pcm.set(chunk,offset);offset+=chunk.length;}s.chunks=[];
      await decode(s,resample(pcm,rate));
    }
    function recording(s) {
      s.phase='recording';label.textContent='说完了';button.classList.add('listening');button.setAttribute('aria-pressed','true');
      status.textContent='正在听，请提问。说完点“说完了”。';
      clearTimeout(s.timer);s.timer=setTimeout(()=>finish(s),maxSeconds*1000);
    }
    function useSystemService(s) {
      const native = s.native = new systemRecognition();
      native.lang='zh-CN'; native.interimResults=false;
      native.onstart=()=>{if(current===s)recording(s);};
      native.onresult=e=>{const text=Array.from(e.results,r=>r[0].transcript).join('');done(s,text,'请确认识别文字，再点“请栗栗回答”。');};
      native.onend=()=>done(s,'','没有听到完整问题。可以重试或用键盘听写。');
      native.onerror=()=>done(s,'','系统语音服务不可用，可以使用键盘听写或识别已有录音。');
      native.start();
    }
    button.onclick=async()=>{
      if(current){if(current.phase==='recording')return finish(current);cancel();return;}
      if(!hasMic){keyboardInput();return;}
      const s=startSession(); label.textContent='取消'; status.textContent='请允许浏览器使用麦克风。';
      s.timer=setTimeout(()=>done(s,'','麦克风没有响应，请检查浏览器权限或使用键盘听写。'),25000);
      try {
        if(!hasCapture){useSystemService(s);return;}
        const ctx=s.context=new Context();
        const resumed=ctx.resume(); resumed.catch(()=>{});
        const stream=await navigator.mediaDevices.getUserMedia({audio:{channelCount:1,echoCancellation:true,noiseSuppression:true}});
        if(current!==s){stream.getTracks().forEach(t=>t.stop());return;}
        s.stream=stream;await resumed;if(current!==s)return;
        s.source=ctx.createMediaStreamSource(stream); s.node=ctx.createScriptProcessor(2048,1,1);
        s.node.onaudioprocess=e=>{
          if(s!==current || s.phase!=='recording')return;
          const chunk=e.inputBuffer.getChannelData(0).slice(); s.chunks.push(chunk); s.count+=chunk.length;
          if(s.count>=ctx.sampleRate*maxSeconds)finish(s);
        };
        s.source.connect(s.node);s.node.connect(ctx.destination);recording(s);
        stream.getAudioTracks()[0].onended=()=>finish(s);
      } catch(error) {
        const denied=['NotAllowedError','SecurityError'].includes(error.name);
        done(s,'',denied?'麦克风权限未开启。请在浏览器的网站设置中允许麦克风，或用键盘听写。':'麦克风未能开始录音。请检查设备麦克风，或使用下方的听写与录音入口。');
      }
    };
    audioFile.onchange=async()=>{
      const file=audioFile.files?.[0];if(!file)return;
      const s=startSession();s.phase='file';label.textContent='取消识别';status.textContent='正在读取录音…';
      try {await decode(s,await readRecording(file));}
      catch(e){done(s,'',e.message==='duration'?'请选择 30 秒以内、16 MB 以下的提问录音。':'无法读取这段录音，请尝试 WAV 格式或键盘听写。');}
    };
  }
  return {wire,cancel};
}

;/* All teaching media belongs to this document. Only source citations leave it. */
(() => {
  const embeddedMedia = document.getElementById('lesson-media');
  const media = embeddedMedia ? JSON.parse(embeddedMedia.textContent) : null;
  embeddedMedia?.remove();
  const data = JSON.parse(document.getElementById('lesson-data').textContent);
  const urls = new Map();
  function asset(path) {
    const key = path.replace(/^(?:\.\/|\/cell-potency\/)/, '');
    if (!media) return new URL(key, document.baseURI).href;
    if (!urls.has(key)) {
      const item = media[key];
      if (!item) throw new Error('缺少课堂素材：' + key);
      const bytes = Uint8Array.from(atob(item[1]), c => c.charCodeAt(0));
      urls.set(key, URL.createObjectURL(new Blob([bytes], {type:item[0]})));
      delete media[key];
    }
    return urls.get(key);
  }

  const normalize = text => text.toLowerCase().replace(/[\s\p{P}\p{S}]/gu, '');
  const entries = data.presets.entries.filter(entry => entry.enabled);
  const clarify = {decision:'confirm'};
  function match(question) {
    const q = normalize(question);
    if (!q || entries.some(entry => entry.exclude.some(word => q.includes(word)))) return {decision:'none'};
    const scores = entries.map(entry => {
      const examples = [entry.question, ...entry.variants].map(normalize);
      if (examples.includes(q)) return {id:entry.id, score:100};
      const pairs = word => new Set(Array.from(word.slice(1), (_, i) => word.slice(i, i + 2)));
      const input = pairs(q);
      const similarity = Math.max(...examples.map(example => {
        const other = pairs(example);
        let shared = 0;
        for (const p of input) if (other.has(p)) shared++;
        return 2 * shared / Math.max(1, input.size + other.size);
      }));
      return {id:entry.id, score:similarity};
    }).sort((a,b) => b.score - a.score);
    const answer = entryId => ({decision:'answer', entryId});
    if (scores[0].score === 100) return answer(scores[0].id);
    const design = /设计|验证|检验|核移植|实验.{0,4}(怎么做|步骤|方案)|怎么证明/.test(q);
    const reason = /为什么|原因|为何|怎么会|是不是|会不会/.test(q);
    const topical = /细胞|分化|全能|发育|完整个体|蝌蚪|胚胎|供核|这个假设|我们.{0,2}假设/.test(q);
    if (design && reason && topical) return clarify;
    if (design && (topical || /核移植|帮.{0,5}设计.{0,3}实验/.test(q))) return answer('design');
    if (reason && topical) return answer('hypothesis');
    if (scores[0].score >= .48 && scores[0].score - scores[1].score >= .14) return answer(scores[0].id);
    return scores[0].score >= .3 ? clarify : {decision:'none'};
  }

  const {wire:wireMicrophone, cancel:cancelMic} = createLessonVoice();
  document.getElementById('notes-open').addEventListener('click', cancelMic);

  const compact = matchMedia('(max-width: 1000px), (max-height: 550px)');
  const toggle = document.getElementById('companion-toggle');
  let controls;
  function toggleHelper(open) {
    document.body.classList.toggle('companion-open', open);
    toggle.setAttribute('aria-expanded', String(open));
    toggle.textContent = open ? '收起栗栗' : '栗栗';
    controls?.setCollapsed(compact.matches && !open);
  }
  function wireHelper(api) {
    controls = api; toggle.disabled = false;
    toggleHelper(false);
    toggle.onclick = () => toggleHelper(!document.body.classList.contains('companion-open'));
    compact.addEventListener('change', () => toggleHelper(false));
    const lesson = document.getElementById('lesson');
    const observer = new MutationObserver(() => {
      if (compact.matches && document.body.classList.contains('companion-open')) toggleHelper(false);
    });
    observer.observe(lesson, {attributes:true, attributeFilter:['data-stage']});
  }
  function leavePage() {
    cancelMic();
    if (compact.matches && document.body.classList.contains('companion-open')) toggleHelper(false);
  }
  document.addEventListener('visibilitychange', () => { if (document.hidden) cancelMic(); });
  document.getElementById('fullscreen').hidden = !document.documentElement.requestFullscreen;
  window.potencyPortable = {asset, content:data.content, manifest:data.manifest, match, wireHelper, wireMicrophone, leavePage};
})();
