# PunProject — ทะเบียนโปรเจกต์ รพ.ร้องกวาง

- หน้าเว็บ: `index.html` (GitHub Pages)
- API: `gas/Code.gs` (Apps Script ใน Google Sheet PunProject)
- เข้าสู่ระบบด้วย Gmail + รหัส OTP ครั้งแรก แล้วตั้ง PIN · จำเครื่องไว้ 30 วัน · ใส่ PIN ครั้งหนึ่งใช้ได้ 4 ชั่วโมง
- เก็บโปรเจกต์เข้า "คลัง" ได้ (คอลัมน์ `Archive` ใน Sheet) เพื่อไม่ให้หน้ารวมรก
- ทำมือถือหาย: Run `forgetAllDevices` ใน Apps Script ทุกเครื่องต้องขอ OTP ใหม่
- เฉพาะอีเมลใน Script property `ALLOWED_EMAILS` เท่านั้นที่เข้าได้ (ไม่เก็บอีเมลในโค้ด)
- repo นี้ไม่มีข้อมูลโปรเจกต์หรือรหัสผ่าน ข้อมูลทั้งหมดอยู่ใน Google Sheet

## ติดตั้ง
1. เปิด Sheet PunProject → Extensions → Apps Script → วาง `gas/Code.gs` แทนไฟล์เดิม (ลบไฟล์ Index เดิมได้)
2. Project Settings → Script properties → เพิ่ม `ALLOWED_EMAILS` ใส่อีเมลที่ให้เข้าได้ (หลายอีเมลคั่นด้วยจุลภาค)
3. Deploy → New deployment → Web app · Execute as **Me** · Who has access **Anyone**
4. ใส่ URL ที่ลงท้าย `/exec` ใน `API_URL` ของ `index.html`
