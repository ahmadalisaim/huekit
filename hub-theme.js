const button=document.querySelector('#theme')
function render(dark){
  document.documentElement.classList.toggle('dark',dark)
  document.querySelector('meta[name="theme-color"]').content=dark?'#171520':'#f6f7fb'
  const label=dark?'Switch to light mode':'Switch to dark mode'
  button.title=label;button.setAttribute('aria-label',label)
}
function saved(){try{return localStorage.getItem('theme')==='dark'}catch{return false}}
render(saved())
button.hidden=false
button.addEventListener('click',()=>{
  const dark=!document.documentElement.classList.contains('dark')
  render(dark)
  try{localStorage.setItem('theme',dark?'dark':'')}catch{/* Keep the in-session choice. */}
})
window.addEventListener('pageshow',()=>render(saved()))
window.addEventListener('storage',e=>{if(e.key==='theme'||e.key===null)render(saved())})
