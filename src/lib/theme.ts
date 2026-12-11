/** Light / dark appearance, chosen per device in Settings (or following the device's own setting). */
export type ThemeChoice = 'light' | 'dark' | 'system'

const KEY = 'qb.theme'
const media = () => matchMedia('(prefers-color-scheme: dark)')

export const getTheme = (): ThemeChoice => {
  const v = localStorage.getItem(KEY)
  return v === 'dark' || v === 'system' ? v : 'light'
}

function apply() {
  const choice = getTheme()
  const dark = choice === 'dark' || (choice === 'system' && media().matches)
  document.documentElement.dataset.theme = dark ? 'dark' : 'light'
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#0f1115' : '#2563eb')
}

export function setTheme(choice: ThemeChoice) {
  localStorage.setItem(KEY, choice)
  apply()
}

/** Apply the saved choice now and follow the device when it's set to "Match system". */
export function startTheme() {
  apply()
  media().addEventListener('change', apply)
}
