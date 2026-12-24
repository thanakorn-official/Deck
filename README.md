# Deck

เปลี่ยนมือถือและแท็บเล็ตให้เป็นแผงปุ่มสั่งงานคอม Windows ใช้ได้หลายเครื่องพร้อมกัน เป็น Extension ของ [NOAH](https://github.com/thanakorn-official/NOAH) และใช้เดี่ยว ๆ ได้

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/phone-dark.png">
  <img src="docs/phone-light.png" alt="แผงบนมือถือ: ปุ่มไมค์ เสียง ปุ่มลัด และโควตา AI" width="300">
</picture>
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/window-dark.png">
  <img src="docs/window-light.png" alt="หน้าต่างบนคอม: แก้ปุ่มและเลือกอุปกรณ์" width="560">
</picture>

- เปิดปิดไมค์ ปรับเสียง คุมเพลง เปิดโปรแกรมหรือเว็บ กดคีย์ และล็อกคอม
- แก้ปุ่มได้จากหน้าต่างบนคอม แผงทุกเครื่องเปลี่ยนตามทันที
- เปิดโปรแกรมที่ติดตั้งผ่าน NOAH และดูโควตา AI ที่ใช้ไป (เมื่อ NOAH เปิดอยู่)
- ปุ่มไมค์ใช้ไมค์ตัวเดียวกับที่เลือกไว้ใน [Microphone](https://github.com/thanakorn-official/Microphone)
- อัปเดตตัวเองได้ ภาษาไทยและอังกฤษ ธีมสว่างและมืด

## เชื่อมอุปกรณ์

**สาย USB (Android)** เปิด USB debugging เสียบสาย แล้วกด "เปิดแผงบนเครื่องนี้" ในหน้าต่าง Deck หรือเปิด `http://localhost:8765` บนเครื่องนั้น ต้องมี `adb` จาก [SDK Platform-Tools](https://developer.android.com/tools/releases/platform-tools) ในคอม แตกไว้ที่ `C:\platform-tools`

**Wi-Fi (มือถือหรือแท็บเล็ตใดก็ได้)** เปิด "ผ่าน Wi-Fi" กด "เพิ่มเครื่องผ่าน Wi-Fi" แล้วสแกน QR ใช้เฉพาะเครือข่ายที่ไว้ใจ เช่นที่บ้าน เพราะข้อมูลระหว่างมือถือกับคอมไม่ได้เข้ารหัส เบราว์เซอร์ไม่ยอมให้หน้าที่เปิดผ่าน Wi-Fi สั่งเปิดหน้าจอค้าง ถ้าต้องการให้ใช้สาย USB หรือตั้งในมือถือ

## ความปลอดภัย

- มือถือส่งได้แค่ชื่อปุ่ม คำสั่งของแต่ละปุ่มอยู่ในคอมและไม่ถูกส่งออกไป
- ปิด Wi-Fi ไว้ตั้งแต่แรก ตอนปิดไม่มีอะไรรอรับจากเครือข่าย ตอนเปิดรับเฉพาะเครื่องที่สแกน QR จากหน้าจอคอม QR ใช้ได้ครั้งเดียวภายใน 5 นาที เลิกจับคู่ได้ทีละเครื่อง
- เว็บไซต์อื่นสั่งกดปุ่มไม่ได้
- ทาง USB แอปอื่นในมือถือเครื่องนั้นเรียก Deck ได้เช่นกัน ปิดเครื่องที่ไม่ใช้ได้ในหน้าต่าง Deck

## พัฒนา

ต้องมี Node.js 24, Rust 1.92 ขึ้นไป (MSVC) และ WebView2

```powershell
corepack enable
pnpm install
pnpm tauri build --debug --no-bundle
```

หน้าบนมือถือมาจากไฟล์ที่ฝังในโปรแกรม จึงต้อง build ก่อน `pnpm tauri dev` ใช้ดูได้เฉพาะหน้าต่างบนคอม

ตรวจงาน: `pnpm typecheck`, `pnpm test` และ `cargo test` ใน `src-tauri` เทสต์ไม่กดปุ่มจริงและไม่เปิดพอร์ตสู่เครือข่าย

```text
web/window/             หน้าต่างบนคอม (React)
web/phone/              แผงบนมือถือ (React)
src-tauri/src/server.rs เว็บเซิร์ฟเวอร์ที่มือถือเรียก และการตรวจว่าใครเข้าได้
src-tauri/src/deck.rs   การตั้งค่าและการจับคู่
src-tauri/src/adb.rs    อุปกรณ์บนสาย USB
src-tauri/src/hands.rs  สิ่งที่ปุ่มทำกับคอม
src-tauri/src/noah.rs   โควตา AI และโปรแกรมจาก NOAH
```

รุ่นแรกที่เขียนด้วย Python อยู่ที่ tag `python-version` ปล่อยเวอร์ชันใหม่ตาม[วิธีของ NOAH](https://github.com/thanakorn-official/NOAH/blob/main/docs/RELEASING.md)
