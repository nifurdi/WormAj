// Spaja igru u jednu HTML datoteku (dist/gamenik.html) – radi i bez poslužitelja (offline način)
const fs = require('fs');
const path = require('path');
const pub = (f) => fs.readFileSync(path.join(__dirname, 'public', f), 'utf8');
let html = pub('index.html');
html = html.replace('<script src="engine.js"></script>', () => '<script>\n' + pub('engine.js') + '\n</script>');
html = html.replace('<script src="client.js"></script>', () => '<script>\n' + pub('client.js') + '\n</script>');
fs.mkdirSync(path.join(__dirname, 'dist'), { recursive: true });
fs.writeFileSync(path.join(__dirname, 'dist', 'gamenik.html'), html);
console.log('dist/gamenik.html', (html.length / 1024).toFixed(1) + ' KB');
