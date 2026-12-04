window.pacificaMessage.onMessage(state=>{
 document.getElementById('name').textContent=state.name||'New message';
 document.getElementById('body').textContent=state.body||'Open Pacifica to read the message.';
 document.getElementById('kind').textContent=state.channel==='email'?'Email':'Text message';
 document.body.classList.toggle('dark',state.theme==='dark');
 const card=document.querySelector('.card');card.style.animation='none';void card.offsetWidth;card.style.animation='';
});
document.getElementById('open').onclick=()=>window.pacificaMessage.action('open');
document.getElementById('dismiss').onclick=()=>window.pacificaMessage.action('dismiss');
