const form = document.querySelector('form')
const {mode,host,port} = form.elements
const submit = form.querySelector('[type=submit]')
const cancel = form.querySelector('[type=button]')
const output = form.querySelector('output')
function refresh() {
  const ssh = mode.value === 'ssh'
  host.disabled = !ssh
  if (!ssh) host.value = ''
  host.required = ssh
  host.placeholder = ssh ? '例如 work' : '127.0.0.1'
  document.querySelector('#tip').textContent = ssh
    ? '先在系统终端核对主机指纹，确认可以通过密钥或 SSH 代理免交互登录。'
    : '连接这台电脑上的工程服务，或使用已经转发到本机的端口。'
  document.querySelector('#serve').textContent = 'npm run workbench -- .mindmap ' + port.value
  document.querySelector('#code').textContent = 'node server/web.mjs code ' + port.value
  output.value = ''
}
function busy(active) {
  form.querySelector('fieldset').disabled = active
  submit.disabled = active
  submit.textContent = active ? '正在连接…' : '打开工作台'
  cancel.hidden = !active
}
form.oninput = refresh
form.onsubmit = event => {
  event.preventDefault()
  output.value = ''
  busy(true)
  window.launcher.connect({mode:mode.value,host:host.value.trim(),port:port.value})
}
cancel.onclick = () => window.launcher.cancel()
window.launcher.status(({error}) => {
  busy(false)
  output.value = error
})
refresh()
