# جرد تقنية المعلومات

Al-Amin Warehouse هو تطبيق سطح مكتب عربي يعمل محلياً لإدارة جرد تقنية المعلومات. يتضمن الإصدار الحالي تهيئة قاعدة SQLite، كتالوج الموصلات، وفهرسة البحث العربي عبر FTS5.

## التشغيل

يتطلب بناء المشروع Node.js 24 LTS. من PowerShell:

```powershell
git clone https://github.com/DevAhmadAlkhuja/Al-Amin-Warehouse.git
cd Al-Amin-Warehouse
npm ci
npm run build
npm start
```

ينزّل `npm ci` الاعتماديات وElectron للتحضير الأولي. يعمل التطبيق المبني بعدها دون اتصال. للتطوير استخدم `npm run dev`.

## التحقق

```powershell
npm test
npm run test:desktop
```

يختبر الأمر الأول SQLite والبحث وواجهات IPC. يتطلب اختبار سطح المكتب نسخة مبنية وجلسة رسومية، ويستخدم مجلد بيانات مؤقتاً.

## البيانات المحلية

ينشئ التطبيق مجلد `IT-Inventory-Data` تحت مسار `userData` الخاص بـElectron. يحتوي على `inventory.db` و`config/room_layout.json` ومجلدات الوسائط والنسخ الاحتياطية. تتضمن نسخة المصدر العامة 45 موصلاً و18 موقعاً تجريبياً. يحتفظ التطبيق بمحتويات قاعدة البيانات ومخطط الغرفة المحلي عند إعادة التشغيل.

تمر عمليات القراءة عبر `window.api.app.status()` و`window.api.items.search({ text })` و`window.api.connectors.search({ text })`. تُطبّق تسوية النص العربي عند تحديث فهرس الجرد وعند البحث. استخدم اتصال التطبيق عند الكتابة لأن مشغلات SQLite تعتمد على دالة التسوية المسجّلة عليه.
