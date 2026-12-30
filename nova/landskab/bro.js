// Fortæller portalen, hvornår landskabet er klar.
window.NovaDiaryApp = Object.fromEntries(['ready', 'broken', 'lit'].map((k) => [k, (v) => parent.postMessage({ nova: k, v }, '*')]));
