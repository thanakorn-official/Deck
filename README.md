# Deck

เปลี่ยนมือถือและแท็บเล็ตให้เป็นแผงปุ่มสั่งงานคอม Windows ใช้ได้หลายเครื่องพร้อมกัน เป็น Extension ของ [NOAH](https://github.com/thanakorn-official/NOAH) และใช้เดี่ยว ๆ ได้

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/phone-dark.png">
  <img src="docs/phone-light.png" alt="หน้าแรกของแผง: ปุ่มไมค์ เสียง และปุ่มลัด" width="250">
</picture>
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/phone-look-dark.png">
  <img src="docs/phone-look-light.png" alt="หน้าที่สอง: นาฬิกา เพลง การทำงานของคอม แบต โควตา AI และจับเวลา" width="250">
</picture>
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/window-dark.png">
  <img src="docs/window-light.png" alt="หน้าต่างบนคอม: จัดหน้าของแผงและเลือกอุปกรณ์" width="640">
</picture>

- มีได้หลายหน้า เลือกได้ว่าจะปัดซ้าย ขวา ขึ้น หรือลงเพื่อไปหน้าถัดไป
- ใส่ได้ 9 อย่าง เลือกขนาดได้: ปุ่ม ไมค์ เสียง นาฬิกา เพลงที่เล่นอยู่ การทำงานของคอม แบต โควตา AI และจับเวลา
- ปุ่มเปิดโปรแกรมหรือเว็บ กดคีย์ คุมเพลง และล็อกคอม
- ลากจัดหน้าได้จากหน้าต่างบนคอม แผงทุกเครื่องเปลี่ยนตามทันที
- คลิกไอคอนข้างนาฬิกาเพื่อดูว่าเครื่องไหนต่ออยู่ คลิกขวาเพื่อเปิดหน้าต่างหรือปิดโปรแกรม
- เปิดโปรแกรมที่ติดตั้งผ่าน NOAH และดูโควตา AI ที่ใช้ไป (เมื่อ NOAH เปิดอยู่)
- ปุ่มไมค์ใช้ไมค์ตัวเดียวกับที่เลือกไว้ใน [Microphone](https://github.com/thanakorn-official/Microphone)
- อัปเดตตัวเองได้ ภาษาไทยและอังกฤษ ธีมสว่างและมืด

## เชื่อมอุปกรณ์

**สาย USB (Android)** เปิด USB debugging เสียบสาย แล้วกด "ติดตั้งแอปแล้วเปิดแผง" ในหน้าต่าง Deck แอปมีขนาด 62 KB ใช้ได้โดยไม่ต้องมีอินเทอร์เน็ตหรือเบราว์เซอร์ และหาคอมเองเมื่อเสียบสายครั้งถัดไป OPPO และ Xiaomi ต้องเปิด "ติดตั้งผ่าน USB" ในตัวเลือกนักพัฒนาก่อน ถ้าไม่อยากลงแอป เปิด `http://localhost:8765` ในเบราว์เซอร์ของเครื่องนั้นแทนได้ ต้องมี `adb` จาก [SDK Platform-Tools](https://developer.android.com/tools/releases/platform-tools) ในคอม แตกไว้ที่ `C:\platform-tools`

**Wi-Fi (มือถือหรือแท็บเล็ตใดก็ได้)** เปิด "ผ่าน Wi-Fi" กด "เพิ่มเครื่องผ่าน Wi-Fi" แล้วสแกน QR ใช้เฉพาะเครือข่ายที่ไว้ใจ เช่นที่บ้าน เพราะข้อมูลระหว่างมือถือกับคอมไม่ได้เข้ารหัส เบราว์เซอร์ไม่ยอมให้หน้าที่เปิดผ่าน Wi-Fi สั่งเปิดหน้าจอค้าง ถ้าต้องการให้ใช้สาย USB หรือตั้งในมือถือ

**iPad และ iPhone** ใช้ผ่าน Wi-Fi เท่านั้น สแกน QR ด้วยกล้องแล้วเปิดใน Safari (iOS 14 ขึ้นไป) ถ้าไม่เจอ Safari ให้เปิดคืนที่ การตั้งค่า > เวลาหน้าจอ > ข้อจำกัดเนื้อหา > แอปที่อนุญาต หรือสแกนด้วยแอปอื่นที่เปิดเว็บได้ เช่น LINE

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
android/                แอป Android ที่เปิดแผงโดยไม่ต้องใช้เบราว์เซอร์
src-tauri/src/server.rs เว็บเซิร์ฟเวอร์ที่มือถือเรียก และการตรวจว่าใครเข้าได้
src-tauri/src/live.rs   ส่งสิ่งที่เปลี่ยนให้มือถือ อ่านคอมเฉพาะตอนที่มีมือถือเปิดแผงอยู่
src-tauri/src/deck.rs   การตั้งค่าและการจับคู่
src-tauri/src/adb.rs    อุปกรณ์บนสาย USB
src-tauri/src/hands.rs  สิ่งที่ปุ่มทำกับคอม
src-tauri/src/noah.rs   โควตา AI และโปรแกรมจาก NOAH
```

หลังแก้ `android/` ให้รัน `pnpm android` ซึ่งใช้ Android SDK กับ Java ของ Android Studio แล้ว commit `src-tauri/app/` ไปด้วย กุญแจเซ็นแอปอยู่นอก repo ที่ `~/.noah/deck-android.keystore` ถ้าเปลี่ยนกุญแจ เครื่องที่ลงแอปไว้แล้วจะอัปเดตไม่ได้

รุ่นแรกที่เขียนด้วย Python อยู่ที่ tag `python-version` ปล่อยเวอร์ชันใหม่ตาม[วิธีของ NOAH](https://github.com/thanakorn-official/NOAH/blob/main/docs/RELEASING.md)
