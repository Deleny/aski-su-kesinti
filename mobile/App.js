import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Linking,
  Modal,
  Pressable,
  StatusBar,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
// Expo'nun hazır ikon seti (Expo Go'da zaten var)
import { Ionicons } from '@expo/vector-icons';

// Kesinti listesinin okunduğu adres (GitHub'daki repodan gelir)
const JSON_ADRESI =
  'https://raw.githubusercontent.com/Deleny/aski-su-kesinti/main/kesintiler.json';

// ASKİ'nin resmî kesinti sayfası (verinin geldiği yer)
const ASKI_ADRESI = 'https://www.aski.gov.tr/tr/Kesinti.aspx';

// Seçilen ilçenin telefonda saklandığı anahtar
const ILCE_ANAHTARI = 'secilenIlce';

// Son açılışta görülen kesintilerin id'lerinin saklandığı anahtar ("YENİ" etiketi için)
const GORULEN_ANAHTARI = 'gorulenKesintiler';

// En son başarıyla indirilen listenin saklandığı anahtar (internet yokken gösterilir)
const SON_VERI_ANAHTARI = 'sonVeri';

// İnternet çok yavaşsa ya da sunucu cevap vermezse indirmeyi bu kadar
// bekledikten sonra bırakırız; uygulama "Yükleniyor..."da takılı kalmaz.
const ISTEK_ZAMAN_ASIMI_MS = 15000;

// "Tümü" ve Ankara'nın 25 ilçesi. Yazılış, scraper'ın ürettiği
// ilçe adlarıyla (Türkçe büyük harf) birebir aynı olmalı; ekranda ilceAdi() ile yazılır.
const ILCELER = [
  'Tümü',
  'AKYURT', 'ALTINDAĞ', 'AYAŞ', 'BALA', 'BEYPAZARI',
  'ÇAMLIDERE', 'ÇANKAYA', 'ÇUBUK', 'ELMADAĞ', 'ETİMESGUT',
  'EVREN', 'GÖLBAŞI', 'GÜDÜL', 'HAYMANA', 'KAHRAMANKAZAN',
  'KALECİK', 'KEÇİÖREN', 'KIZILCAHAMAM', 'MAMAK', 'NALLIHAN',
  'POLATLI', 'PURSAKLAR', 'SİNCAN', 'ŞEREFLİKOÇHİSAR', 'YENİMAHALLE',
];

// Ekranda gösterilecek ilçe adı: "YENİMAHALLE" -> "Yenimahalle".
// Veride adlar büyük harfle duruyor (eşleştirme onlarla yapılıyor); sadece
// yazarken çeviriyoruz. Türkçe İ/I harflerini toLowerCase() bilmediği için elle.
function ilceAdi(ad) {
  if (!ad || ad === 'Tümü') return ad;
  const kucuk = ad.replace(/İ/g, 'i').replace(/I/g, 'ı').toLowerCase();
  const ilkHarf = { i: 'İ', ı: 'I' }[kucuk[0]] || kucuk[0].toUpperCase();
  return ilkHarf + kucuk.slice(1);
}

// Türkiye saati UTC+3 (yaz saati uygulaması yok). JSON'daki kesinti saatlerinde
// saat dilimi yazmıyor; telefonun saat diliminden bağımsız olsun diye farkı biz ekliyoruz.
const TURKIYE_FARKI_MS = 3 * 60 * 60 * 1000;

// Türkiye saatine göre bugünün (gun = 0), yarının (1) ya da dünün (-1) tarihi: "2026-12-30"
function turkiyeTarihi(gun) {
  return new Date(Date.now() + TURKIYE_FARKI_MS + gun * 24 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 10);
}

// "2026-11-15T12:40:00" -> "15.11.2026 12:40"; bugün, yarın ya da dünse "Bugün 12:40".
// Bilerek Date kullanmıyoruz: saatler zaten Türkiye saati, telefonun
// saat dilimine göre kaymasın diye metni parçalayıp yeniden diziyoruz.
// Saat kısmı yoksa ("2026-11-15") sadece tarih yazılır; tanımadığımız bir
// biçim gelirse uygulama çökmesin diye metni olduğu gibi gösteririz.
function tarihYaz(iso) {
  if (!iso) return 'Belirtilmemiş';
  const [tarih, saat = ''] = iso.split('T');
  const parcalar = tarih.split('-');
  if (parcalar.length !== 3) return iso;
  const [yil, ay, gun] = parcalar;
  const saatMetni = saat.slice(0, 5);
  if (!saatMetni) return `${gun}.${ay}.${yil}`;
  const yakinGun = {
    [turkiyeTarihi(-1)]: 'Dün',
    [turkiyeTarihi(0)]: 'Bugün',
    [turkiyeTarihi(1)]: 'Yarın',
  }[tarih];
  return yakinGun ? `${yakinGun} ${saatMetni}` : `${gun}.${ay}.${yil} ${saatMetni}`;
}

// "2026-11-15T12:40:00" (Türkiye saati) şu andan kaç dakika sonra? Geçmişteyse eksi sayı.
// Tarih yoksa ya da okunamıyorsa null döner. Saat kısmı yoksa gece yarısı sayılır.
function dakikaSonra(iso) {
  if (!iso) return null;
  const tamIso = iso.includes('T') ? iso : `${iso}T00:00:00`;
  const zaman = Date.parse(tamIso + 'Z') - TURKIYE_FARKI_MS;
  if (Number.isNaN(zaman)) return null;
  return Math.round((zaman - Date.now()) / 60000);
}

// 45 -> "45 dk", 135 -> "2 saat 15 dk", 2879 -> "1 gün 23 saat"
// (Sadece "1 gün" yazsaydık, 2 gün sonraki kesinti de "1 gün" görünürdü.)
function sureYaz(dakika) {
  if (dakika < 60) return `${dakika} dk`;
  if (dakika < 24 * 60) {
    const saat = Math.floor(dakika / 60);
    const kalanDakika = dakika % 60;
    return kalanDakika ? `${saat} saat ${kalanDakika} dk` : `${saat} saat`;
  }
  const gun = Math.floor(dakika / (24 * 60));
  const kalanSaat = Math.floor((dakika % (24 * 60)) / 60);
  return kalanSaat ? `${gun} gün ${kalanSaat} saat` : `${gun} gün`;
}

// "2026-12-05T13:40:45+03:00" -> "3 saat önce" (bu tarihte saat dilimi yazıyor)
function neZamanOnce(iso) {
  const dakika = Math.round((Date.now() - Date.parse(iso)) / 60000);
  if (Number.isNaN(dakika)) return 'bilinmiyor';
  return dakika < 1 ? 'az önce' : `${sureYaz(dakika)} önce`;
}

// Kesinti başladı mı? (ASKİ planlı kesintileri saatinden önce de yayınlıyor)
// Başlangıç saati bilinmiyorsa kesinti listede olduğu için başlamış sayıyoruz.
function basladiMi(kesinti) {
  const dakika = dakikaSonra(kesinti.ariza_tarihi);
  return dakika === null || dakika <= 0;
}

// Süren ya da planlanan bir kesintinin şu anki durumu, tek cümle.
// "gecikti": tahmini bitiş saati geçtiği hâlde kesinti hâlâ listede.
function zamanDurumu(kesinti) {
  if (!basladiMi(kesinti)) {
    return { metin: `${sureYaz(dakikaSonra(kesinti.ariza_tarihi))} sonra başlayacak`, gecikti: false };
  }
  const bitis = dakikaSonra(kesinti.tamir_tarihi);
  if (bitis === null) {
    return { metin: 'Sürüyor, bitiş saati belirtilmemiş', gecikti: false };
  }
  if (bitis > 0) {
    return { metin: `Sürüyor, tahmini bitiş ${sureYaz(bitis)} sonra`, gecikti: false };
  }
  return { metin: 'Tahmini bitiş saati geçti', gecikti: true };
}

// En yeni kesinti en üstte. ASKİ'nin sayfadaki sırası karışık olduğu için kendimiz
// sıralıyoruz; tarihler "2026-12-05T09:40:00" biçiminde, metin olarak sıralamak yeterli.
// Tarihi olmayan kesintiler en alta düşer.
function yeniyeGoreSirala(liste) {
  return [...liste].sort((a, b) => (b.ariza_tarihi || '').localeCompare(a.ariza_tarihi || ''));
}

// Detay metni bundan uzunsa ilk 2 satırı gösterip gerisini katlıyoruz
const DETAY_KISA_SINIR = 120;

// Tek bir kesintiyi gösteren kart.
// yeni: ilçe adının yanında "YENİ" etiketi çıkar.
// gecmis: biten kesinti; zaman durumu satırı gösterilmez.
// ilceGoster: "Tümü" seçiliyken true. Bir ilçe seçiliyken her kartta aynı ad
// tekrar etmesin diye ilçe adını göstermiyoruz.
function KesintiKarti({ kesinti, yeni, gecmis, ilceGoster }) {
  const [detayAcik, setDetayAcik] = useState(false);
  const durum = gecmis ? null : zamanDurumu(kesinti);
  const ustSatirVar = ilceGoster || yeni || gecmis;
  const detay = kesinti.detay || '';
  const detayUzun = detay.length > DETAY_KISA_SINIR;
  return (
    <View style={styles.kart}>
      {ustSatirVar && (
        <View style={styles.kartUst}>
          {ilceGoster && <Text style={styles.kartIlce}>{ilceAdi(kesinti.ilce)}</Text>}
          {yeni && <Text style={styles.yeniEtiketi}>YENİ</Text>}
          {gecmis && <Text style={styles.bittiEtiketi}>Bitti</Text>}
        </View>
      )}

      {/* Kartın asıl bilgisi: hangi mahalleler etkileniyor */}
      <Text style={[styles.etiket, !ustSatirVar && styles.etiketIlk]}>Etkilenen yerler</Text>
      <Text style={styles.etkilenen}>{kesinti.etkilenen_yerler}</Text>
      <Text style={styles.kartKaynak}>{kesinti.kaynak}</Text>
      {durum && (
        <Text style={[styles.zamanDurumu, durum.gecikti && styles.zamanDurumuGecikti]}>
          {durum.metin}
        </Text>
      )}

      <View style={styles.saatSatiri}>
        <View style={styles.saatKutusu}>
          <Text style={styles.etiket}>Arıza</Text>
          <Text style={styles.saat}>{tarihYaz(kesinti.ariza_tarihi)}</Text>
        </View>
        <View style={styles.saatKutusu}>
          <Text style={styles.etiket}>{gecmis ? 'Bitiş (tahmini)' : 'Tahmini tamir'}</Text>
          <Text style={styles.saat}>{tarihYaz(kesinti.tamir_tarihi)}</Text>
        </View>
      </View>

      {/* ASKİ'nin açıklaması çoğu zaman kalıp cümleler; uzunsa katlı başlıyor */}
      <Text style={styles.etiket}>Detay</Text>
      <Text style={styles.metin} numberOfLines={detayUzun && !detayAcik ? 2 : undefined}>
        {detay || 'Belirtilmemiş'}
      </Text>
      {detayUzun && (
        <Pressable
          onPress={() => setDetayAcik(!detayAcik)}
          accessibilityRole="button"
          hitSlop={10}
        >
          <Text style={styles.detayButonu}>
            {detayAcik ? 'Daha az göster' : 'Devamını göster'}
          </Text>
        </Pressable>
      )}
    </View>
  );
}

// Telefonun saat çubuğu, çentiği ve alttaki ana ekran çizgisinin yüksekliğini
// öğrenebilmek için ekranı SafeAreaProvider ile sarıyoruz.
export default function App() {
  return (
    <SafeAreaProvider>
      <AnaEkran />
    </SafeAreaProvider>
  );
}

function AnaEkran() {
  const kenar = useSafeAreaInsets(); // telefonun kenar boşlukları (üst, alt...)
  const [kesintiler, setKesintiler] = useState([]); // şu an süren kesintiler
  const [gecmis, setGecmis] = useState([]); // son 90 günde biten kesintiler
  const [sekme, setSekme] = useState('simdi'); // 'simdi' ya da 'gecmis'
  const [yeniIdler, setYeniIdler] = useState([]); // son açılıştan beri çıkanlar
  const [guncelleme, setGuncelleme] = useState(null);
  const [yukleniyor, setYukleniyor] = useState(true); // ilk açılış
  const [yenileniyor, setYenileniyor] = useState(false); // aşağı çekme
  const [hata, setHata] = useState(false);
  const [eskiVeri, setEskiVeri] = useState(false); // internet yok, kayıtlı liste gösteriliyor
  const [secilenIlce, setSecilenIlce] = useState('Tümü');
  const [modalAcik, setModalAcik] = useState(false);

  // İndirilen (ya da telefonda kayıtlı) veriyi ekrana koyar
  function veriyiGoster(veri) {
    setKesintiler(yeniyeGoreSirala(veri.kesintiler));
    // Eski biçimdeki dosyada geçmiş olmayabilir; o zaman boş liste
    setGecmis(yeniyeGoreSirala(veri.gecmis || []));
    setGuncelleme(veri.guncelleme);
  }

  // JSON'u internetten indirir. İnternet yoksa en son indirilen listeyi gösterir;
  // o da yoksa hata durumuna geçer.
  async function veriyiGetir() {
    // Süre dolunca isteği iptal eder; fetch hata fırlatır ve aşağıdaki
    // catch kayıtlı listeyi gösterir.
    const iptal = new AbortController();
    const zamanlayici = setTimeout(() => iptal.abort(), ISTEK_ZAMAN_ASIMI_MS);
    try {
      // Sona eklenen "?t=..." her seferinde farklı olduğu için
      // telefon eski (önbellekteki) cevabı kullanmaz.
      const yanit = await fetch(JSON_ADRESI + '?t=' + Date.now(), {
        signal: iptal.signal,
      });
      if (!yanit.ok) throw new Error('HTTP ' + yanit.status);
      const veri = await yanit.json();
      if (!Array.isArray(veri.kesintiler)) throw new Error('Beklenmeyen veri');
      veriyiGoster(veri);
      setHata(false);
      setEskiVeri(false);
      AsyncStorage.setItem(SON_VERI_ANAHTARI, JSON.stringify(veri)).catch(() => {});
      await yenileriIsaretle(veri.kesintiler);
    } catch (e) {
      try {
        const kayitli = await AsyncStorage.getItem(SON_VERI_ANAHTARI);
        if (kayitli === null) throw new Error('Kayıtlı liste yok');
        veriyiGoster(JSON.parse(kayitli));
        setEskiVeri(true);
        setHata(false);
      } catch (e2) {
        setHata(true);
      }
    } finally {
      clearTimeout(zamanlayici);
    }
  }

  // Son açılıştan beri çıkan kesintileri bulur ve "YENİ" diye işaretler.
  // Telefonda, en son görülen kesintilerin id listesini saklıyoruz; bu listede
  // olmayan her kesinti yenidir. Etiket uygulama kapanana kadar kalır.
  async function yenileriIsaretle(liste) {
    const idler = liste.map((kesinti) => kesinti.id);
    try {
      const kayitli = await AsyncStorage.getItem(GORULEN_ANAHTARI);
      // Uygulama ilk kez açılıyorsa kayıt yoktur; o zaman her şey "yeni" görünmesin
      if (kayitli !== null) {
        const gorulenler = JSON.parse(kayitli);
        const yeniler = idler.filter((id) => !gorulenler.includes(id));
        setYeniIdler((onceki) => [...onceki, ...yeniler]);
      }
      await AsyncStorage.setItem(GORULEN_ANAHTARI, JSON.stringify(idler));
    } catch (e) {
      // Telefon hafızası okunamazsa sadece etiket çıkmaz, uygulama çalışmaya devam eder
    }
  }

  // Uygulama açılınca bir kez çalışır: kayıtlı ilçeyi oku, veriyi indir
  useEffect(() => {
    async function baslat() {
      const kayitli = await AsyncStorage.getItem(ILCE_ANAHTARI).catch(() => null);
      if (kayitli) setSecilenIlce(kayitli);
      await veriyiGetir();
      setYukleniyor(false);
    }
    baslat();
  }, []);

  // Listeyi aşağı çekince
  async function yenile() {
    setYenileniyor(true);
    await veriyiGetir();
    setYenileniyor(false);
  }

  // Hata ekranındaki "Tekrar dene" butonu
  async function tekrarDene() {
    setYukleniyor(true);
    await veriyiGetir();
    setYukleniyor(false);
  }

  // Listeden bir ilçe seçilince: ekranda göster, telefona kaydet, listeyi kapat
  function ilceSec(ilce) {
    setSecilenIlce(ilce);
    setModalAcik(false);
    AsyncStorage.setItem(ILCE_ANAHTARI, ilce).catch(() => {});
  }

  // Seçili ilçeye göre süzülmüş listeler
  function ilceyeGore(liste) {
    return secilenIlce === 'Tümü'
      ? liste
      : liste.filter((kesinti) => kesinti.ilce === secilenIlce);
  }
  const suAnkiler = ilceyeGore(kesintiler);
  const bitenler = ilceyeGore(gecmis);

  // İlçe listesinde her ilçenin yanında gösterilecek güncel kesinti sayısı
  function ilceKesintiSayisi(ilce) {
    return ilce === 'Tümü'
      ? kesintiler.length
      : kesintiler.filter((kesinti) => kesinti.ilce === ilce).length;
  }
  const gosterilenler = sekme === 'simdi' ? suAnkiler : bitenler;

  // Sekmelerin üstündeki tek satırlık cevap: seçili ilçede şu an kesinti var mı?
  // ("ilçesinde" dedik; "Mamak'ta / Çankaya'da" gibi ek, ilçeye göre değişirdi.)
  const baslamisSayisi = suAnkiler.filter(basladiMi).length;
  const planliSayisi = suAnkiler.length - baslamisSayisi;
  const yer = secilenIlce === 'Tümü' ? 'Ankara genelinde' : `${ilceAdi(secilenIlce)} ilçesinde`;
  let durumMetni =
    baslamisSayisi > 0
      ? `${yer} şu an ${baslamisSayisi} su kesintisi var`
      : `${yer} şu an su kesintisi yok`;
  if (planliSayisi > 0) durumMetni += `, ${planliSayisi} kesinti planlandı`;

  // Boş listede gösterilecek mesaj. "Şu an" sekmesinde cevap zaten yukarıdaki
  // durum satırında yazdığı için burada tekrar etmiyoruz.
  let bosMesaj = null;
  if (sekme === 'gecmis') {
    bosMesaj =
      secilenIlce === 'Tümü'
        ? 'Son 90 günde biten kesinti yok'
        : 'Bu ilçede son 90 günde biten kesinti yok';
  }

  // Ekranın alt kısmı duruma göre değişir: yükleniyor / hata / liste
  let icerik;
  if (yukleniyor) {
    icerik = (
      <View style={styles.orta}>
        <ActivityIndicator size="large" color="#0b5cab" />
        <Text style={styles.ortaMetin}>Yükleniyor...</Text>
      </View>
    );
  } else if (hata) {
    icerik = (
      <View style={styles.orta}>
        <Text style={styles.ortaBaslik}>Kesinti listesi alınamadı</Text>
        <Text style={styles.ortaMetin}>İnternet bağlantını kontrol edip tekrar dene.</Text>
        <Pressable style={styles.buton} onPress={tekrarDene} accessibilityRole="button">
          <Text style={styles.butonYazi}>Tekrar dene</Text>
        </Pressable>
      </View>
    );
  } else {
    icerik = (
      <FlatList
        data={gosterilenler}
        keyExtractor={(kesinti) => kesinti.id}
        renderItem={({ item }) => (
          <KesintiKarti
            kesinti={item}
            yeni={sekme === 'simdi' && yeniIdler.includes(item.id)}
            gecmis={sekme === 'gecmis'}
            ilceGoster={secilenIlce === 'Tümü'}
          />
        )}
        // Alttaki ana ekran çizgisi son kartın üstüne binmesin
        contentContainerStyle={[styles.liste, { paddingBottom: 40 + kenar.bottom }]}
        refreshing={yenileniyor}
        onRefresh={yenile}
        ListEmptyComponent={
          <View style={styles.orta}>
            {bosMesaj && <Text style={styles.ortaBaslik}>{bosMesaj}</Text>}
            <Text style={styles.ortaMetin}>Yenilemek için aşağı çek.</Text>
          </View>
        }
        ListFooterComponent={
          <Text style={styles.altNot}>
            Veriler ASKİ'nin sitesinden otomatik alınır ve birkaç saat gecikebilir.{' '}
            <Text
              style={styles.link}
              accessibilityRole="link"
              onPress={() => Linking.openURL(ASKI_ADRESI)}
            >
              Güncel resmî liste: aski.gov.tr
            </Text>
          </Text>
        }
      />
    );
  }

  return (
    <View style={styles.ekran}>
      <StatusBar barStyle="light-content" />

      {/* Üst kısım: başlık, ilçe seçimi, son güncelleme.
          Üst boşluk telefonun saat çubuğu / çentik yüksekliği kadar. */}
      <View style={[styles.ust, { paddingTop: kenar.top + 8 }]}>
        <Text style={styles.baslik} accessibilityRole="header">
          ASKİ Su Kesintileri
        </Text>
        {/* Ekran okuyucu ikonu okumasın diye etiketi biz veriyoruz */}
        <Pressable
          style={styles.ilceButonu}
          onPress={() => setModalAcik(true)}
          accessibilityRole="button"
          accessibilityLabel={`İlçe seç. Seçili: ${ilceAdi(secilenIlce)}`}
        >
          <Text style={styles.ilceButonuYazi}>İlçe: {ilceAdi(secilenIlce)}</Text>
          <Ionicons name="chevron-down" size={20} color="#5b6470" />
        </Pressable>
        <Text style={styles.guncelleme}>
          {guncelleme
            ? `Liste son değişti: ${neZamanOnce(guncelleme)} (${tarihYaz(guncelleme)})`
            : 'Liste son değişti: -'}
        </Text>

        {/* Şu an / Geçmiş seçimi; parantez içinde seçili ilçedeki sayı */}
        <View style={styles.sekmeler} accessibilityRole="tablist">
          <Pressable
            style={[styles.sekme, sekme === 'simdi' && styles.sekmeSecili]}
            onPress={() => setSekme('simdi')}
            accessibilityRole="tab"
            aria-selected={sekme === 'simdi'}
          >
            <Text style={sekme === 'simdi' ? styles.sekmeYaziSecili : styles.sekmeYazi}>
              Şu an ({suAnkiler.length})
            </Text>
          </Pressable>
          <Pressable
            style={[styles.sekme, sekme === 'gecmis' && styles.sekmeSecili]}
            onPress={() => setSekme('gecmis')}
            accessibilityRole="tab"
            aria-selected={sekme === 'gecmis'}
          >
            <Text style={sekme === 'gecmis' ? styles.sekmeYaziSecili : styles.sekmeYazi}>
              Geçmiş ({bitenler.length})
            </Text>
          </Pressable>
        </View>
      </View>

      {/* Seçili ilçenin durumu: turuncu = kesinti var, yeşil = yok */}
      {/* accessibilityLiveRegion: ilçe değişince Android'in ekran okuyucusu yeni cümleyi okur */}
      {!yukleniyor && !hata && (
        <View
          style={[styles.durumSatiri, baslamisSayisi > 0 ? styles.durumVar : styles.durumYok]}
          accessibilityLiveRegion="polite"
        >
          <Text style={baslamisSayisi > 0 ? styles.durumVarYazi : styles.durumYokYazi}>
            {durumMetni}
          </Text>
        </View>
      )}

      {/* İnternet yoksa telefonda kayıtlı son liste gösteriliyor; bunu açıkça söylüyoruz */}
      {eskiVeri && !yukleniyor && (
        <View style={styles.eskiVeriSatiri}>
          <Text style={styles.eskiVeriYazi}>
            İnternete bağlanılamadı; en son indirilen liste gösteriliyor. Yenilemek için aşağı çek.
          </Text>
        </View>
      )}

      {icerik}

      {/* İlçe seçme penceresi */}
      <Modal visible={modalAcik} transparent onRequestClose={() => setModalAcik(false)}>
        {/* Karartılmış arka plan; boş yere dokununca pencere kapanır */}
        <Pressable style={styles.modalArka} onPress={() => setModalAcik(false)}>
          <View style={styles.modalKutu}>
            <View style={styles.modalUst}>
              <Text style={styles.modalBaslik}>İlçe seç</Text>
              {/* iPhone'da geri tuşu yok; pencereden çıkışı görünür yapıyoruz */}
              <Pressable onPress={() => setModalAcik(false)} hitSlop={10} accessibilityRole="button">
                <Text style={styles.kapatYazi}>Kapat</Text>
              </Pressable>
            </View>
            <FlatList
              data={ILCELER}
              keyExtractor={(ilce) => ilce}
              renderItem={({ item }) => {
                const sayi = ilceKesintiSayisi(item);
                return (
                  <Pressable
                    style={styles.ilceSatiri}
                    onPress={() => ilceSec(item)}
                    accessibilityRole="button"
                    aria-selected={item === secilenIlce}
                    accessibilityLabel={sayi > 0 ? `${ilceAdi(item)}, ${sayi} kesinti` : ilceAdi(item)}
                  >
                    <Text style={item === secilenIlce ? styles.ilceSecili : styles.ilceYazi}>
                      {ilceAdi(item)}
                    </Text>
                    <View style={styles.ilceSag}>
                      {/* Hangi ilçede kesinti olduğu seçmeden görünsün */}
                      {sayi > 0 && <Text style={styles.ilceSayi}>{sayi} kesinti</Text>}
                      {item === secilenIlce && (
                        <Ionicons name="checkmark" size={20} color="#0b5cab" />
                      )}
                    </View>
                  </Pressable>
                );
              }}
            />
          </View>
        </Pressable>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  ekran: { flex: 1, backgroundColor: '#f2f4f7' },

  // Üst kısım
  // paddingTop yok: telefonun saat çubuğuna göre ekranda hesaplanıyor (kenar.top)
  ust: {
    backgroundColor: '#0b5cab',
    paddingHorizontal: 16,
    paddingBottom: 12,
  },
  baslik: { color: '#fff', fontSize: 20, fontWeight: 'bold', marginBottom: 10 },
  ilceButonu: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: '#fff',
    borderRadius: 8,
    paddingVertical: 11,
    paddingHorizontal: 14,
  },
  ilceButonuYazi: { fontSize: 16, color: '#1a1a1a' },
  guncelleme: { color: '#dbe8f6', fontSize: 13, marginTop: 8 },
  sekmeler: {
    flexDirection: 'row',
    marginTop: 10,
    backgroundColor: '#094c8f',
    borderRadius: 8,
    padding: 3,
  },
  sekme: { flex: 1, paddingVertical: 8, borderRadius: 6, alignItems: 'center' },
  sekmeSecili: { backgroundColor: '#fff' },
  // textAlign: yazı büyütülmüş telefonda "Geçmiş (133)" iki satıra inerse de ortalı kalsın
  sekmeYazi: { color: '#dbe8f6', fontSize: 15, textAlign: 'center' },
  sekmeYaziSecili: { color: '#0b5cab', fontSize: 15, fontWeight: 'bold', textAlign: 'center' },

  // Durum satırı (başlığın hemen altı)
  durumSatiri: { paddingVertical: 12, paddingHorizontal: 16 },
  durumVar: { backgroundColor: '#fff1e0' },
  durumYok: { backgroundColor: '#e6f4ea' },
  durumVarYazi: { fontSize: 15, fontWeight: 'bold', color: '#8a3c00' },
  durumYokYazi: { fontSize: 15, fontWeight: 'bold', color: '#1d6b38' },
  eskiVeriSatiri: { backgroundColor: '#e4e7ec', paddingVertical: 10, paddingHorizontal: 16 },
  eskiVeriYazi: { fontSize: 14, lineHeight: 19, color: '#344054' },

  // Liste ve kartlar
  liste: { padding: 16, paddingBottom: 40, flexGrow: 1 },
  altNot: { fontSize: 13, lineHeight: 19, color: '#5b6470', marginTop: 8 },
  link: { color: '#0b5cab', textDecorationLine: 'underline' },
  kart: {
    backgroundColor: '#fff',
    borderRadius: 10,
    padding: 16,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: '#e1e5ea',
  },
  kartUst: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 4 },
  kartIlce: { fontSize: 20, fontWeight: 'bold', color: '#0b5cab' },
  yeniEtiketi: {
    backgroundColor: '#d92d20',
    color: '#fff',
    fontSize: 12,
    fontWeight: 'bold',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 4,
    overflow: 'hidden', // iOS'ta köşe yuvarlaması yazıda da görünsün diye
  },
  // "YENİ" ile aynı biçim, gri: biten kesintiyi süren kesintiden ayırır
  bittiEtiketi: {
    backgroundColor: '#e4e7ec',
    color: '#344054',
    fontSize: 12,
    fontWeight: 'bold',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 4,
    overflow: 'hidden',
  },
  kartKaynak: { fontSize: 14, color: '#5b6470', marginTop: 4 },
  etkilenen: { fontSize: 17, lineHeight: 23, fontWeight: '600', color: '#1a1a1a' },
  etiketIlk: { marginTop: 0 },
  detayButonu: { fontSize: 14, fontWeight: '600', color: '#0b5cab', marginTop: 6 },
  zamanDurumu: { fontSize: 15, fontWeight: '600', color: '#0b5cab', marginTop: 10 },
  zamanDurumuGecikti: { color: '#a63d00' },
  saatSatiri: { flexDirection: 'row', marginTop: 4 },
  saatKutusu: { flex: 1 },
  etiket: { fontSize: 12, color: '#5b6470', marginTop: 12, marginBottom: 2 },
  saat: { fontSize: 16, fontWeight: '600', color: '#1a1a1a' },
  metin: { fontSize: 15, lineHeight: 21, color: '#1a1a1a' },

  // Ortalanmış durum mesajları (yükleniyor, hata, boş liste)
  orta: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  ortaBaslik: { fontSize: 18, fontWeight: 'bold', color: '#1a1a1a', marginBottom: 6 },
  ortaMetin: { fontSize: 15, color: '#5b6470', textAlign: 'center', marginTop: 6 },
  buton: {
    backgroundColor: '#0b5cab',
    borderRadius: 8,
    paddingVertical: 12,
    paddingHorizontal: 28,
    marginTop: 18,
  },
  butonYazi: { color: '#fff', fontSize: 16, fontWeight: '600' },

  // İlçe seçme penceresi
  modalArka: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    justifyContent: 'center',
    padding: 24,
  },
  modalKutu: { backgroundColor: '#fff', borderRadius: 12, maxHeight: '75%', paddingVertical: 8 },
  modalUst: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingRight: 16,
  },
  modalBaslik: { fontSize: 18, fontWeight: 'bold', paddingHorizontal: 16, paddingVertical: 10 },
  kapatYazi: { fontSize: 16, fontWeight: '600', color: '#0b5cab' },
  ilceSag: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  ilceSayi: { fontSize: 14, fontWeight: '600', color: '#8a3c00' },
  ilceSatiri: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 13,
    paddingHorizontal: 16,
    borderTopWidth: 1,
    borderTopColor: '#eef0f3',
  },
  ilceYazi: { fontSize: 16, color: '#1a1a1a' },
  ilceSecili: { fontSize: 16, color: '#0b5cab', fontWeight: 'bold' },
});
