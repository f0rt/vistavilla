package main

import (
	"net/http"
	"strings"

	"github.com/labstack/echo/v4"
)

const notFoundHTML = `<!DOCTYPE html>
<html lang="bg">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Страницата не е намерена — Vista Villa</title>
  <meta name="robots" content="noindex">
  <meta name="theme-color" content="#171E26">
  <link rel="icon" type="image/svg+xml" href="/favicon.svg">
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Onest:wght@400;600;700&display=swap" rel="stylesheet">
  <link rel="stylesheet" href="/css/styles.css">
  <script>(function(){try{var t=localStorage.getItem('vistavilla_theme');if(t==='light')document.documentElement.setAttribute('data-theme','light');}catch(e){}})();</script>
  <style>
    .nf { min-height: 100vh; display: flex; flex-direction: column; background: var(--bg); color: var(--ink); }
    .nf__head { padding: 18px 0; border-bottom: 1px solid var(--line); }
    .nf__brand { display: inline-flex; align-items: center; gap: 12px; font-weight: 700; font-size: 18px; }
    .nf__brand img { width: 40px; height: 40px; }
    .nf__brand .lg-light { display: none; }
    :root[data-theme='light'] .nf__brand .lg-dark { display: none; }
    :root[data-theme='light'] .nf__brand .lg-light { display: block; }
    .nf__main { flex: 1; display: grid; place-items: center; padding: 48px 16px 120px; text-align: center; }
    .nf__card { max-width: 28rem; }
    .nf__code { margin: 0 0 8px; font-size: 15px; font-weight: 600; letter-spacing: 0.08em; text-transform: uppercase; color: var(--muted); }
    .nf__title { margin: 0 0 12px; font-size: clamp(1.5rem, 4vw, 2rem); font-weight: 750; letter-spacing: -0.02em; }
    .nf__text { margin: 0 0 8px; font-size: 16px; color: var(--muted); line-height: 1.55; }
    .nf__home { display: inline-flex; align-items: center; justify-content: center; min-height: 48px; margin-top: 20px; padding: 0 22px; border-radius: 999px; background: var(--cta-bg); color: var(--cta-fg); font-weight: 700; }
    .nf__home:hover { filter: brightness(1.02); }
    .nf__home:focus-visible { outline: 2px solid var(--cta-bg); outline-offset: 3px; }
  </style>
</head>
<body class="nf">
  <header class="nf__head">
    <div class="container nf__brand" aria-label="Vista Villa">
      <img class="lg-dark" src="/img/logo-gold.png" width="40" height="40" alt="">
      <img class="lg-light" src="/img/logo-espresso.png" width="40" height="40" alt="">
      <span>Vista Villa</span>
    </div>
  </header>
  <main class="nf__main">
    <div class="nf__card">
      <p class="nf__code">404</p>
      <h1 class="nf__title">Страницата не е намерена</h1>
      <p class="nf__text">Тази страница не съществува или е преместена.</p>
      <p class="nf__text" lang="en">This page does not exist or may have moved.</p>
      <a class="nf__home" href="/">Обратно към Vista Villa / Back home</a>
    </div>
  </main>
</body>
</html>`

func serveNotFound(c echo.Context) error {
	if strings.HasPrefix(c.Request().URL.Path, "/api/") {
		return echo.NotFoundHandler(c)
	}
	return c.HTML(http.StatusNotFound, notFoundHTML)
}