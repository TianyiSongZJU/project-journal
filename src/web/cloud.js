import {setupCloudIndicator} from './cloud-indicator.js';
export function setupCloud({load,revision,confirmAction,toast,refreshCopies}){
 const panel=document.querySelector('#cloud-panel');
 const q=id=>panel.querySelector('#cloud-'+id);
 panel.innerHTML=`<h2>坚果云同步</h2>
 <p id="cloud-state" role="status">正在读取本机配置…</p>
 <p class="hint" id="cloud-usage"></p>
 <div class="cloud-row" id="cloud-actions" hidden>
 <button id="cloud-sync" class="primary">立即同步</button><button id="cloud-pause">暂停同步</button>
 <button id="cloud-key">查看配对密钥</button><button id="cloud-history">历史快照</button>
 <button id="cloud-change">更新应用密码</button></div>
 <div id="cloud-secret" hidden><p class="hint">请离线保存密钥。另一台电脑配对和数据恢复都需要它。</p>
 <input id="cloud-code" aria-label="配对密钥" type="text" readonly><button id="cloud-hide">隐藏</button></div>
 <div class="cloud-row" id="cloud-archives" hidden><select aria-label="历史快照" id="cloud-list"></select><button id="cloud-restore">下载为同步副本</button></div>
 <button hidden id="cloud-resolve">已核对，冲突项以本机为准</button>
 <form id="cloud-form" hidden autocomplete="off">
 <label>登录邮箱<input id="cloud-email" type="email" required></label>
 <label>应用密码<input id="cloud-password" type="password" autocomplete="new-password" required placeholder="坚果云 WebDAV 应用密码"></label>
 <label id="cloud-pair">配对密钥<input id="cloud-token" type="password" autocomplete="off" placeholder="首台电脑生成的 64 位密钥"></label>
 <label id="cloud-new"><input id="cloud-create" type="checkbox">首台电脑，创建加密仓库</label>
 <p class="hint">先停用旧目录同步并备份。配对时保留两端独有记录，有冲突时请核对副本。</p>
 <button class="primary">保存并连接</button></form>`;
 let busy=false,lastConflict='',paused=false,editing=false,configured=false;
 const hide=()=>{q('code').value='';q('secret').hidden=true};
 q('hide').onclick=hide;
 document.addEventListener('visibilitychange',hide);
 new MutationObserver(()=>{if(panel.closest('[hidden]'))hide()}).observe(panel.parentElement,{attributes:true,attributeFilter:['hidden']});
 async function post(Action,body={}){
 const res=await fetch('/api/cloud',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({Action,...body})});
 if(!res.ok)throw Error('读取坚果云设置失败');
 const v=await res.json();if(v.Error)throw Error(v.Error);return v
 }
 function paint(v){
 if(v.Busy){configured=true;q('state').textContent='正在同步…';return}
 configured=v.Configured;paused=v.Paused;
 q('actions').hidden=!configured;q('form').hidden=configured&&!editing;
 q('email').readOnly=configured;if(configured)q('email').value=v.Email;
 q('pair').hidden=configured||q('create').checked;q('new').hidden=configured;
 q('state').textContent=paused?'同步已暂停':v.Message||(v.Pending?'云端有更新，等待本机编辑完成':configured?(v.Last?'上次同步于 '+v.Last:'等待首次同步'):'尚未连接');
 q('usage').textContent=configured? v.Email+(v.Up>=350000000?' · 已降至每 15 分钟同步':' · 每 5 分钟同步')+' · 本机本月上传 '+(v.Up/1e6).toFixed(2)+' / 440 MB，下载 '+(v.Down/1e6).toFixed(2)+' / 1350 MB':'';
 q('pause').textContent=paused?'继续同步':'暂停同步';q('sync').disabled=paused;
 q('resolve').hidden=!v.Conflict||paused;
 if(v.Conflict&&lastConflict!==v.Conflict){toast(v.Message,true);refreshCopies()}
 lastConflict=v.Conflict;
 }
 async function act(action,body={}){
 if(busy)return;busy=true;
 if(action!=='status')q('state').textContent='正在处理…';
 try{
 const v=await post(action,body);
 if(action==='configure'){editing=false;q('password').value='';q('token').value=''}
 paint(v);
 if(v.Key){q('secret').hidden=false;q('code').value=v.Key;q('code').select();setTimeout(hide,60000)}
 if(v.Archives){q('archives').hidden=false;q('list').replaceChildren(...v.Archives.map(n=>new Option(n.replace('month-','月度 ').replace('week-','每周 '),n)))}
 if(v.Copied){await refreshCopies();toast('已下载，请在同步副本中对比')}
 if(v.Pending&&v.Pending!==revision()&&!window.journalHasUnsaved()){await post("sync");return}
 if(v.Pending&&v.Pending===revision()&&!window.journalHasUnsaved()&&!document.querySelector('dialog[open],textarea:focus,input:focus,[contenteditable]:focus')){
 const main=document.querySelector('main');main.inert=true;
 try{const data=await post('apply',{Revision:revision()});if(data.Applied){await load();toast('已合并坚果云更新')}}finally{main.inert=false}
 }
 }catch(e){q('state').textContent=e.message;if(action!=='status')toast(e.message,true)}
 finally{busy=false}
 }
 q('create').onchange=()=>q('pair').hidden=q('create').checked;
 q('form').onsubmit=e=>{e.preventDefault();act('configure',{Create:!configured&&q('create').checked,Auth:{Email:q('email').value.trim(),Password:q('password').value.trim(),Key:q('token').value.trim()}})};
 q('change').onclick=()=>{editing=!editing;q('form').hidden=!editing;q('password').value=''};
 q('key').onclick=()=>act('key');q('sync').onclick=()=>act('sync');
 q('pause').onclick=()=>act(paused?'resume':'pause');
 q('history').onclick=()=>act('archives');q('restore').onclick=()=>act('restore',{Archive:q('list').value});
 q('resolve').onclick=async()=>{const Resolve=lastConflict;if(await confirmAction('确认已核对冲突项','冲突项将采用本机当前内容，其他记录继续合并。请先在同步副本中保留需要的修改。'))act('sync',{Resolve})};
 setupCloudIndicator(()=>act('sync'),()=>post('details'));
 act('status');setInterval(()=>{if(configured||!panel.closest('[hidden]'))act('status')},5000)
}
