(() => {
  const status = document.getElementById('offline-status');
  const retry = document.getElementById('offline-retry');
  const label = document.getElementById('notes-open');
  const display = (text,ready=false) => {
    status.textContent=text;
    label.textContent=ready?'教师说明 · 可离线':'教师说明';
  };
  if (!navigator.serviceWorker) {
    display('当前浏览器未提供离线保存功能。请用 Safari 或 Chrome 打开课堂网址。');return;
  }
  if (matchMedia('(pointer:coarse) and (min-width:700px) and (min-height:550px)').matches)
    document.body.dataset.edition='tablet';
  const failed = () => {
    display('离线课件还没准备好。请联网并确认储存空间充足，然后重试。');
    retry.hidden=false;
  };
  async function prepare() {
    retry.hidden=true;
    display('正在保存课堂画面、配音和中文语音模型，请暂时保持联网。');
    try {
      const registration = await navigator.serviceWorker.register('./sw.js');
      const watch = worker => {
        if (!worker) return;
        const verify = () => {
          if (worker.state==='activated') worker.postMessage({type:'offline-check'});
          if (worker.state==='redundant' && !registration.active) failed();
        };
        worker.addEventListener('statechange',verify);verify();
      };
      registration.addEventListener('updatefound',()=>watch(registration.installing));
      watch(registration.installing);watch(registration.active);
    } catch { failed(); }
  }
  navigator.serviceWorker.addEventListener('message',({data})=>{
    if(data?.type!=='offline-status')return;
    if(data.complete) {
      retry.hidden=true;
      display('已可离线使用。课堂画面、配音和中文语音模型均已保存到当前设备。',true);
    } else failed();
  });
  retry.onclick=async()=>{
    const reg=await navigator.serviceWorker.getRegistration();
    if(reg?.active) reg.active.postMessage({type:'offline-repair'});
    await prepare();
  };
  prepare();
})();
