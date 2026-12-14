/*
  GridWatch — Monitor Energi DC & Kontrol Beban 4 Kanal  —  ESP32 DevKit V1 (30 pin)

  Disesuaikan dengan skematik KiCad:
    I2C   : SDA = GPIO21, SCL = GPIO22  (INA219 semua di +3V3)
    INA219: J3 = 0x40 (kanal 1), J4 = 0x41 (kanal 2), J5 = 0x44 (kanal 3), J6 = 0x45 (kanal 4)
    Relay : RELAY1 = GPIO33, RELAY2 = GPIO25, RELAY3 = GPIO26, RELAY4 = GPIO27
  Tidak ada layar fisik. Semua pemantauan lewat website.

  Alur: baca 4 INA219 -> kirim JSON ke /api/ingest -> balasan membawa perintah relay/LED
        dari website -> relay dan LED diatur.

  Lonjakan saat menyala: setiap relay berubah OFF -> ON, arus kanal itu dibaca cepat selama
  1,2 detik. Puncak arus dan lama sampai arus stabil dikirim pada kiriman berikutnya
  (field "startup"). Server memakainya untuk Device Learning.

  Library (Arduino IDE > Library Manager):
    - "ArduinoJson"      oleh Benoit Blanchon (versi 7.x)
    - "Adafruit INA219"  oleh Adafruit (pasang juga "Adafruit BusIO" kalau diminta)
  Board: "ESP32 Dev Module" (paket "esp32" by Espressif).
*/

#include <WiFi.h>
#include <WiFiClient.h>
#include <WiFiClientSecure.h>
#include <HTTPClient.h>
#include <ArduinoJson.h>
#include <Wire.h>
#include <Adafruit_INA219.h>

// ================== ISI SESUAI MILIKMU ==================
const char* WIFI_SSID    = "NAMA_HOTSPOT";
const char* WIFI_PASS    = "PASSWORD_HOTSPOT";
// Server online : "https://NAMA-PROJECT.vercel.app/api/ingest"
// Mode lokal    : "http://IP-LAPTOP:3002/api/ingest" (lihat jendela `npm run lokal`, laptop dan ESP32 di Wi-Fi yang sama)
const char* API_URL      = "https://NAMA-PROJECT.vercel.app/api/ingest";
const char* DEVICE_TOKEN = "SAMA_DENGAN_DEVICE_TOKEN_DI_SERVER";
// ========================================================

// true  = baca INA219 sungguhan.
// false = kirim data simulasi (berguna untuk uji relay tanpa sensor terpasang).
const bool PAKAI_SENSOR = true;

// ---- Pin (sesuai skematik) ----
const int PIN_SDA = 21;
const int PIN_SCL = 22;
const int LED_PIN = 2;                                  // LED bawaan DevKit (GPIO2, tidak dipakai skematik)
const int RELAY_PIN[4] = {33, 25, 26, 27};              // RELAY1..RELAY4

// Modul relay umumnya "aktif LOW" (IN = LOW -> relay menyala).
// Jika relay malah terbalik saat diuji, ubah menjadi false.
const bool RELAY_AKTIF_LOW = true;

// ---- INA219: alamat tiap kanal (atur lewat jumper A0/A1 di modul) ----
//   0x40 = tanpa jumper | 0x41 = A0 | 0x44 = A1 | 0x45 = A0 + A1
Adafruit_INA219 ina[4] = {
  Adafruit_INA219(0x40), Adafruit_INA219(0x41),
  Adafruit_INA219(0x44), Adafruit_INA219(0x45)
};
bool inaAda[4] = {false, false, false, false};

const unsigned long INTERVAL_MS   = 3000;   // jeda antar pengiriman
const unsigned long WIFI_RETRY_MS = 8000;   // jeda antar percobaan sambung ulang Wi-Fi

// ---- Pengukuran lonjakan saat menyala ----
const unsigned long STARTUP_WINDOW_MS = 1200;  // lama pembacaan cepat setelah relay menyala
const unsigned long STARTUP_TAIL_MS   = 200;   // 200 ms terakhir dianggap arus stabil
const float ARUS_MIN_A = 0.005f;               // di bawah ini dianggap tidak ada arus

bool ledOn = false;
bool relayOn[4] = {false, false, false, false};
unsigned long lastSend = 0;
unsigned long lastWifiTry = 0;

struct Startup {
  bool ada;
  float puncakA;
  unsigned long durasiMs;
};
Startup startup[4] = {};

void setLed(bool on) {
  ledOn = on;
  digitalWrite(LED_PIN, on ? HIGH : LOW);
}

// Tulis level relay sesuai logika aktif LOW/HIGH.
void tulisRelay(int k, bool on) {
  digitalWrite(RELAY_PIN[k], (on == RELAY_AKTIF_LOW) ? LOW : HIGH);
}

float bacaArusA(int k) {
  float mA = ina[k].getCurrent_mA();
  if (fabsf(mA) < 1.5f) mA = 0.0f;    // buang derau kecil saat tanpa beban
  return fabsf(mA) / 1000.0f;
}

// Baca arus secepat mungkin selama 1,2 detik setelah relay menyala.
// Durasi = waktu sampai arus terakhir kali lebih dari 120% arus stabil.
void ukurLonjakan(int k) {
  startup[k].ada = false;
  if (!PAKAI_SENSOR || !inaAda[k]) return;
  unsigned long t0 = millis();
  float puncak = 0, jumlahEkor = 0;
  int nEkor = 0;
  static float arus[400];
  static unsigned long waktu[400];
  int n = 0;
  while (millis() - t0 < STARTUP_WINDOW_MS && n < 400) {
    float a = bacaArusA(k);
    unsigned long t = millis() - t0;
    arus[n] = a;
    waktu[n] = t;
    n++;
    if (a > puncak) puncak = a;
    if (t >= STARTUP_WINDOW_MS - STARTUP_TAIL_MS) { jumlahEkor += a; nEkor++; }
    delayMicroseconds(1500);
  }
  if (puncak < ARUS_MIN_A || nEkor == 0) return;   // beban tidak menarik arus
  float stabil = jumlahEkor / nEkor;
  unsigned long durasi = 0;
  for (int j = 0; j < n; j++) {
    if (arus[j] > stabil * 1.2f && arus[j] > ARUS_MIN_A) durasi = waktu[j];
  }
  startup[k] = {true, puncak, durasi};
  Serial.printf("  Lonjakan kanal %d: puncak %.3f A, stabil %.3f A, %lu ms (%d sampel)\n", k + 1, puncak, stabil, durasi, n);
}

void setRelay(int k, bool on) {
  bool baruMenyala = on && !relayOn[k];
  relayOn[k] = on;
  tulisRelay(k, on);
  if (baruMenyala) ukurLonjakan(k);
}

void sambungWiFi(unsigned long timeoutMs) {
  WiFi.mode(WIFI_STA);
  WiFi.setAutoReconnect(true);
  WiFi.begin(WIFI_SSID, WIFI_PASS);
  Serial.print("Menyambung ke Wi-Fi");
  unsigned long t0 = millis();
  while (WiFi.status() != WL_CONNECTED && millis() - t0 < timeoutMs) {
    delay(300);
    Serial.print(".");
  }
  if (WiFi.status() == WL_CONNECTED) {
    Serial.print("\nTersambung. IP: ");
    Serial.println(WiFi.localIP());
  } else {
    Serial.println("\nBelum tersambung, akan dicoba lagi di loop().");
  }
}

// Nilai acak di sekitar "base" (+/- jitter). Hanya untuk mode simulasi.
float simulasi(float base, float jitter) {
  return base + (random(-100, 101) / 100.0f) * jitter;
}

// Baca satu kanal. Mengembalikan false jika kanal tidak punya data (sensor tidak terdeteksi).
bool bacaKanal(int k, float &v, float &i, float &p) {
  if (!PAKAI_SENSOR) {
    v = simulasi(5.0f, 0.05f);
    i = relayOn[k] ? fabsf(simulasi(0.10f * (k + 1), 0.003f)) : 0.0f;
    p = v * i;
    return true;
  }
  if (!inaAda[k]) return false;
  v = ina[k].getBusVoltage_V();       // tegangan di sisi VIN- (sisi beban)
  i = bacaArusA(k);
  p = v * i;
  return isfinite(v) && isfinite(i);
}

// Susun JSON untuk /api/ingest. Kanal tanpa sensor dilewati.
String buatPayload(int &jumlahKanal) {
  JsonDocument doc;
  doc["uptime_s"] = millis() / 1000;
  doc["rssi"] = WiFi.RSSI();
  doc["led_on"] = ledOn;

  // Status relay selalu dikirim, supaya server bisa mencocokkan relay dengan arus.
  JsonObject relay = doc["relay_on"].to<JsonObject>();
  for (int k = 0; k < 4; k++) {
    char kunci[8];
    snprintf(kunci, sizeof(kunci), "relay%d", k + 1);
    relay[kunci] = relayOn[k];
  }

  JsonArray kanal = doc["kanal"].to<JsonArray>();
  jumlahKanal = 0;
  for (int k = 0; k < 4; k++) {
    float v, i, p;
    if (!bacaKanal(k, v, i, p)) continue;
    JsonObject o = kanal.add<JsonObject>();
    o["ch"] = k + 1;
    o["v"] = roundf(v * 100.0f) / 100.0f;
    o["i"] = roundf(i * 1000.0f) / 1000.0f;
    o["p"] = roundf(p * 1000.0f) / 1000.0f;
    if (startup[k].ada) {
      JsonObject s = o["startup"].to<JsonObject>();
      s["peak_a"] = roundf(startup[k].puncakA * 1000.0f) / 1000.0f;
      s["duration_ms"] = startup[k].durasiMs;
    }
    jumlahKanal++;
    Serial.printf("  K%d: %.2f V  %.3f A  %.3f W  (relay %s)\n", k + 1, v, i, p, relayOn[k] ? "ON" : "OFF");
  }

  String out;
  serializeJson(doc, out);
  return out;
}

// Terapkan perintah dari respons server.
void terapkanPerintah(JsonVariantConst perintah) {
  JsonVariantConst led = perintah["led"];
  if (led.is<bool>() && led.as<bool>() != ledOn) {
    setLed(led.as<bool>());
    Serial.printf("Perintah baru: LED %s\n", ledOn ? "ON" : "OFF");
  }
  for (int k = 0; k < 4; k++) {
    char kunci[8];
    snprintf(kunci, sizeof(kunci), "relay%d", k + 1);
    JsonVariantConst r = perintah[kunci];
    if (r.is<bool>() && r.as<bool>() != relayOn[k]) {
      Serial.printf("Perintah baru: RELAY %d %s\n", k + 1, r.as<bool>() ? "ON" : "OFF");
      setRelay(k, r.as<bool>());
    }
  }
}

// Kirim data, lalu baca perintah dari respons.
bool kirimDanSinkron() {
  int jumlah = 0;
  String payload = buatPayload(jumlah);
  if (jumlah == 0) {
    Serial.println("Tidak ada kanal yang terbaca (cek kabel I2C / alamat INA219). Pengiriman dilewati.");
    return false;
  }

  bool https = strncmp(API_URL, "https://", 8) == 0;
  WiFiClientSecure clientAman;
  WiFiClient clientBiasa;
  if (https) clientAman.setInsecure();  // PROTOTIPE: sertifikat server tidak diperiksa.

  HTTPClient http;
  http.setTimeout(8000);
  bool mulai = https ? http.begin(clientAman, API_URL) : http.begin(clientBiasa, API_URL);
  if (!mulai) {
    Serial.println("http.begin gagal. Periksa API_URL.");
    return false;
  }
  http.addHeader("Content-Type", "application/json");
  http.addHeader("x-device-token", DEVICE_TOKEN);

  int code = http.POST(payload);
  bool ok = code == 200;

  if (ok) {
    // Data lonjakan sudah diterima server, jangan dikirim ulang.
    for (int k = 0; k < 4; k++) startup[k].ada = false;
    String body = http.getString();
    JsonDocument res;
    DeserializationError err = deserializeJson(res, body);
    if (!err) {
      Serial.printf("OK (200). %d kanal terkirim.\n", jumlah);
      http.end();
      terapkanPerintah(res["perintah"]);
      return true;
    }
    Serial.printf("Respons bukan JSON valid: %s\n", err.c_str());
  } else if (code == 401) {
    Serial.println("DITOLAK (401): DEVICE_TOKEN di sketch tidak sama dengan di server.");
  } else if (code > 0) {
    Serial.printf("Server membalas HTTP %d: %s\n", code, http.getString().c_str());
  } else {
    Serial.printf("Gagal terhubung: %s\n", http.errorToString(code).c_str());
  }

  http.end();
  return ok;
}

void setup() {
  Serial.begin(115200);
  delay(300);

  // Relay: tulis level MATI dulu, baru jadikan output, supaya tidak berkedip saat boot.
  for (int k = 0; k < 4; k++) {
    tulisRelay(k, false);
    pinMode(RELAY_PIN[k], OUTPUT);
    tulisRelay(k, false);
  }
  pinMode(LED_PIN, OUTPUT);
  setLed(false);

  Wire.begin(PIN_SDA, PIN_SCL);
  Wire.setClock(400000);   // 400 kHz supaya pembacaan lonjakan lebih rapat
  if (PAKAI_SENSOR) {
    for (int k = 0; k < 4; k++) {
      inaAda[k] = ina[k].begin();   // begin() memakai kalibrasi 32 V / 2 A
      Serial.printf("INA219 kanal %d: %s\n", k + 1, inaAda[k] ? "terdeteksi" : "TIDAK terdeteksi");
    }
    // Kalibrasi lain (opsional, panggil setelah begin):
    //   ina[k].setCalibration_32V_1A();    // resolusi lebih halus, maks 1 A
    //   ina[k].setCalibration_16V_400mA(); // untuk beban kecil, maks 400 mA
  } else {
    Serial.println("MODE SIMULASI: data kanal dibuat acak.");
  }

  randomSeed(micros());
  sambungWiFi(20000);
}

void loop() {
  if (WiFi.status() != WL_CONNECTED) {
    if (millis() - lastWifiTry > WIFI_RETRY_MS) {
      lastWifiTry = millis();
      Serial.println("Wi-Fi putus, mencoba sambung ulang...");
      WiFi.disconnect();
      WiFi.begin(WIFI_SSID, WIFI_PASS);
    }
    delay(50);
    return;
  }

  if (millis() - lastSend >= INTERVAL_MS) {
    lastSend = millis();
    kirimDanSinkron();
  }
}
