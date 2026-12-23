const root = document.querySelector('.tour')
const slides = [...root.querySelectorAll('.slide')]
const nav = root.querySelector('.tour-nav')
const dots = [...nav.querySelectorAll('.dots button')]
const motion = nav.querySelector('.motion')
const reduce = matchMedia('(prefers-reduced-motion: reduce)')
let index = 0, paused = reduce.matches, hovering = false, timer
function schedule() {
  clearTimeout(timer)
  if (!paused && !hovering && !document.hidden && !root.matches(':focus-within')) timer = setTimeout(() => show((index+1)%slides.length), 6000)
}
function show(next) {
  index = next
  slides.forEach((s,i) => {s.inert = i !== index; s.setAttribute('aria-hidden', String(i !== index))})
  dots.forEach((d,i) => d.setAttribute('aria-current',String(i===index)))
  nav.querySelector('.tour-count').textContent = '0'+(index+1)+' / 04'
  schedule()
}
function playback() {
  const name = paused ? 'Play slideshow' : 'Pause slideshow'
  motion.setAttribute('aria-label', name); motion.title = name
  motion.firstElementChild.textContent = paused ? '▶' : 'Ⅱ'
  schedule()
}
motion.addEventListener('click',()=> {paused = !paused; playback()})
dots.forEach((dot,i) => {
  dot.addEventListener('click',()=>show(i))
  dot.addEventListener('keydown',event => {
    const n = {ArrowRight:(i+1)%4,ArrowLeft:(i+3)%4,Home:0,End:3}[event.key]
    if(n===undefined) return
    event.preventDefault(); dots[n].focus(); show(n)
  })
})
root.addEventListener('pointerenter',e => {if(e.pointerType==='mouse'){hovering=true;schedule()}})
root.addEventListener('pointerleave',()=>{hovering=false;schedule()})
root.addEventListener('focusin',schedule)
root.addEventListener('focusout',()=>queueMicrotask(schedule))
document.addEventListener('visibilitychange',schedule)
reduce.addEventListener('change',()=>{paused=reduce.matches;playback()})
for(const swatch of root.querySelectorAll('.swatch')) swatch.addEventListener('click',()=>{
  root.querySelector('.color-paper').style.setProperty('--ink-sample',swatch.style.getPropertyValue('--sw'))
  for(const s of root.querySelectorAll('.swatch')) s.setAttribute('aria-pressed',String(s===swatch))
  schedule()
})
nav.hidden = false
playback()
