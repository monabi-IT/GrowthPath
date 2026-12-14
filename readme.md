# مسیر رشد | Growth Path

بازی آموزشی رشد و توسعه فردی دانشجویان، با الهام از Snake و به‌صورت PWA قابل نصب و آفلاین.

## فایل‌ها

- `index.html` — پوسته‌ی HTML (بدون اسکریپت/استایل inline)
- `styles.css` — تمام استایل‌ها
- `themes.js` — تعریف ۱۰ تم
- `i18n.js` — دیکشنری دو زبانه (فارسی/انگلیسی) و متن باکس‌ها
- `game.js` — منطق بازی، شبکه‌ی پویا، localStorage، نصب PWA
- `manifest.json` — تعریف PWA
- `sw.js` — سرویس‌ورکر (cache-first برای asset، network-first برای HTML)
- `icons/` — آیکون‌های SVG

## اجرای محلی

پروژه بدون build اجرا می‌شود. کافی است یک سرور استاتیک ساده اجرا کنید:

```bash
# Python 3
python3 -m http.server 8080

# یا Node
npx serve .
