import { boot } from './game'

const container = document.getElementById('app')
if (!container) throw new Error('#app container not found')
boot(container)
