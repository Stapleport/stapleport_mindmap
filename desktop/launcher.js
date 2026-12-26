const form = document.querySelector('form')
const {mode,host,directory,install,port} = form.elements
const submit = form.querySelector('[type=submit]')
const cancel = form.querySelector('[type=button]')
const output = form.querySelector('output')
const sshFields = form.querySelector('#ssh')
const localFields = form.querySelector('#local')
const local = () => window.launcher.allowLocal && mode.value === 'local'

form.querySelector('.options').hidden = !window.launcher.allowLocal
function refresh() {
  const useLocal = local()
  sshFields.disabled = sshFields.hidden = useLocal
  localFields.disabled = localFields.hidden = !useLocal
  if (useLocal) {
    document.querySelector('#serve').textContent = 'npm run workbench -- --local .mindmap ' + port.value
    document.querySelector('#code').textContent = 'node server/web.mjs code ' + port.value
  }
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
  const useLocal = local()
  if (!useLocal && !directory.value.startsWith('/')) {
    directory.focus()
    output.value = '请填写远端工程的绝对路径，以 / 开头。'
    return
  }
  if (!useLocal && !/^\/[A-Za-z0-9._/-]+$/.test(install.value)) {
    install.focus()
    output.value = '请填写源码根目录的绝对路径，以 / 开头，仅使用英文字母、数字和 / _ - .'
    return
  }
  output.value = ''
  busy(true)
  window.launcher.connect(useLocal
    ? {mode:'local',port:port.value}
    : {mode:'ssh',host:host.value.trim(),directory:directory.value,install:install.value})
}
cancel.onclick = () => window.launcher.cancel()
window.launcher.status(({error}) => {
  busy(false)
  output.value = error
})
refresh()
