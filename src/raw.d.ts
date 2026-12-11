/** Vite: import a file's text with `?raw` (used to show setup scripts the user copies). */
declare module '*?raw' {
  const text: string
  export default text
}
