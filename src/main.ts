import { boot } from './game'
import { AssetLibrary } from './world/assetLibrary'

const container = document.getElementById('app')
if (!container) throw new Error('#app container not found')

// Preload every bundled GLB before boot: characters and props arrive before
// the first frame, so no pop-in mid-game.
const library = new AssetLibrary()
library
  .loadAll()
  .then(() => {
    container.textContent = ''
    boot(container, library)
  })
  .catch((err: unknown) => {
    container.textContent = 'Не удалось загрузить ресурсы игры. Проверьте установку.'
    throw err
  })
