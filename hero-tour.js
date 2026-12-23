const root = document.querySelector('.tour')
const slides = [...root.querySelectorAll('.slide')]
const nav = root.querySelector('.tour-nav')
const dots = [...nav.querySelectorAll('.dots button')]
const reduce = matchMedia('(prefers-reduced-motion: reduce)')
let index = 0, pointerDown = false, keyboard = false, timer
function schedule() {
  clearTimeout(timer)
  if (!reduce.matches && !pointerDown && !document.hidden && !(keyboard && root.matches(':focus-within'))) timer = setTimeout(() => show((index+1)%slides.length), 6000)
}
function show(next) {
  index = next
  slides.forEach((s,i) => {s.inert = i !== index; s.setAttribute('aria-hidden', String(i !== index))})
  dots.forEach((d,i) => d.setAttribute('aria-current',String(i===index)))
  schedule()
}
dots.forEach((dot,i) => {
  dot.addEventListener('click',()=>show(i))
  dot.addEventListener('keydown',event => {
    const count = dots.length
    const n = {ArrowRight:(i+1)%count,ArrowLeft:(i+count-1)%count,Home:0,End:count-1}[event.key]
    if(n===undefined) return
    event.preventDefault(); dots[n].focus(); show(n)
  })
})
document.addEventListener('keydown',()=>{keyboard=true;schedule()})
document.addEventListener('pointerdown',e=>{keyboard=false;pointerDown=root.contains(e.target);schedule()})
for(const type of ['pointerup','pointercancel'])window.addEventListener(type,()=>{pointerDown=false;schedule()})
root.addEventListener('focusin',schedule)
root.addEventListener('focusout',()=>queueMicrotask(schedule))
document.addEventListener('visibilitychange',schedule)
reduce.addEventListener('change',schedule)
for(const swatch of root.querySelectorAll('.swatch')) swatch.addEventListener('click',()=>{
  root.querySelector('.color-paper').style.setProperty('--ink-sample',swatch.style.getPropertyValue('--sw'))
  for(const s of root.querySelectorAll('.swatch')) s.setAttribute('aria-pressed',String(s===swatch))
  schedule()
})
nav.hidden = false
schedule()
