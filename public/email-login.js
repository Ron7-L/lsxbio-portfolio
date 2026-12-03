import {api,esc} from './shared.js';

export function mountEmailLogin(root,brand,onLogin){
  let email='',challenge='';
  function render(){
    const verifying=Boolean(challenge);
    const fields=verifying
      ? '<label>邮箱验证码<input name="code" type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="6" pattern="[0-9]{6}" required></label>'
      : '<label>登录邮箱<input name="email" type="email" autocomplete="email" maxlength="254" required value="'+esc(email)+'"></label>';
    root.innerHTML='<div class="login-brand">'+brand+'</div><section class="login-wrap remote-login"><section class="login"><h1>'+(verifying?'输入邮箱验证码':'登录摄影工作室')+'</h1><p>'+(verifying?'如果 '+esc(email)+' 已获授权，请到邮箱查收六位验证码。验证码 10 分钟内有效。':'使用邮箱验证码登录，此浏览器会记住登录状态 3 天。')+'</p><form>'+fields+'<button class="solid" type="submit">'+(verifying?'验证并登录':'发送验证码')+'</button></form>'+(verifying?'<button type="button" class="login-back">返回或重新发码</button>':'')+'<p id="status" role="status" aria-live="polite"></p></section></section>';
    const form=root.querySelector('form'),submit=form.querySelector('button'),back=root.querySelector('.login-back');
    if(back)back.onclick=()=>{challenge='';render()};
    form.querySelector('input').focus();
    form.onsubmit=async event=>{
      event.preventDefault();
      if(submit.disabled)return;
      submit.disabled=true;
      if(back)back.disabled=true;
      const status=root.querySelector('#status');
      status.textContent=verifying?'正在验证…':'正在发送…';
      try{
        if(verifying){
          await api('/api/login/verify','POST',{email,challenge,code:form.elements.code.value});
          await onLogin();
        }else{
          email=form.elements.email.value.trim();
          const result=await api('/api/login','POST',{email});
          challenge=result.challenge;
          render();
        }
      }catch(error){
        status.textContent=error.message;
        if(verifying)form.elements.code.select();
      }finally{
        submit.disabled=false;
        if(back)back.disabled=false;
      }
    };
  }
  render();
}
