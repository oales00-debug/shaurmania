# shaurmania
SHAURMANIA — interactive street food concept preview.

## Сторінка доставки

[Замовлення](https://oales00-debug.github.io/shaurmania/order/) працює на GitHub Pages з гілки main. Локальний запуск з кореня репозиторію — `python3 -m http.server 3000`. Тести — `node --test order.test.mjs` (Node 22+).

Без контактів у `order/settings.mjs` доступні лише чернетки. Для ручного надсилання вкажіть публічне ім’я отримувача без @ в `telegram`. Клієнт сам надсилає підготовлений текст у Telegram. Текст потрапляє в посилання на чат.

### Автоматичні сповіщення

1. Створіть окремого бота через [@BotFather](https://t.me/BotFather) командою `/newbot`, відкрийте чат з ним і натисніть Start. Для особистого чату потрібен числовий ID отримувача з поля message.chat.id у [getUpdates](https://core.telegram.org/bots/api#getupdates) вашого бота.
2. У локальному терміналі з кореня клонованого репозиторію виконайте команди нижче. Уведіть значення секретів у прихованих запитах Wrangler. Не додавайте токен у GitHub Pages, код, URL сайту чи листування.

```sh
npx wrangler@4 login
npx wrangler@4 deploy
npx wrangler@4 secret put BOT_TOKEN
npx wrangler@4 secret put CHAT_ID
```

3. Збережіть HTTPS-адресу Worker з результату deploy у `endpoint` у файлі `order/settings.mjs`, залиште `telegram` порожнім та опублікуйте зміну в main. Перевірте тестове замовлення в чаті. Успішна відповідь означає, що Telegram прийняв повідомлення. Прийняття кухнею підтверджується окремо.
4. Обробник обмежує частоту запитів на IP, перевіряє координати й обчислює ціни. Перед приготуванням звірте адресу з позначкою на карті й підтвердьте контакт покупця. База даних замовлень відсутня.

### Дані

- Відстань по прямій від Grote Markt (51.2211, 4.3997) до 5 км включно, плюс [Deurne, © Stad Antwerpen, Studiedienst / SSO GIS](https://www.arcgis.com/home/item.html?id=8a36fae23d574f9ba0c26ba16747da0e). Межа з [шару 109](https://geodata.antwerpen.be/arcgissql/rest/services/P_Portal/portal_publiek2/MapServer/109), WGS84.
- Адреси та вибрані точки перевіряє Digitaal Vlaanderen Geolocation v4. Карта © OpenStreetMap contributors. Кошик зберігає на пристрої лише кількості страв.
- Ціни в євро за страви, без розрахунку вартості доставки. Фото і меню взято з цього репозиторію. Після змін цін або зони повторно розгорніть Worker.
