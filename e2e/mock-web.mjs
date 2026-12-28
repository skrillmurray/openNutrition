// A stand-in for SearXNG and one nutrition page, for the "Find on the web" e2e test.
import { createServer } from 'node:http'

const PORT = 3297
const page = `<!doctype html><html><body><h1>Subway Footlong Italian B.M.T. Nutrition Facts</h1>
<table><tr><th>Calories</th><td>720</td></tr><tr><th>Total Fat</th><td>32g</td></tr><tr><th>Saturated Fat</th><td>12g</td></tr>
<tr><th>Sodium</th><td>2,600mg</td></tr><tr><th>Carbohydrates</th><td>78g</td></tr><tr><th>Protein</th><td>38g</td></tr></table></body></html>`

createServer((req, res) => {
  const u = new URL(req.url, `http://localhost:${PORT}`)
  if (u.pathname === '/health') return res.end('ok')
  if (u.pathname === '/search') {
    res.setHeader('content-type', 'application/json')
    return res.end(JSON.stringify({ results: [{ url: `http://localhost:${PORT}/page`, title: 'Fast food nutrition', content: '720 calories' }] }))
  }
  if (u.pathname === '/page') {
    res.setHeader('content-type', 'text/html; charset=utf-8')
    return res.end(page)
  }
  res.statusCode = 404
  res.end()
}).listen(PORT)
