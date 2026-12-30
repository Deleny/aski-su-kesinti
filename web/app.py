# ASKİ su kesintilerinin web sayfası (Streamlit).
# Mobil uygulamayla aynı kesintiler.json dosyasını GitHub'dan okur.
# Çalıştırmak için: .\venv\Scripts\streamlit.exe run web\app.py
from datetime import datetime, timedelta, timezone

import requests
import streamlit as st

# Bot bu dosyayı GitHub'da güncelliyor (mobil uygulamadaki adresle aynı)
JSON_ADRESI = "https://raw.githubusercontent.com/Deleny/aski-su-kesinti/main/kesintiler.json"

# Streamlit Cloud'un sunucusu UTC saatiyle çalışıyor; hesapları Türkiye saatiyle yapıyoruz
TURKIYE_SAATI = timezone(timedelta(hours=3))

# Geçmiş sekmesinde bir seferde gösterilen kesinti sayısı
GECMIS_ADIM = 10

# "Tümü" ve Ankara'nın 25 ilçesi; scraper'ın yazdığı adlarla birebir aynı
ILCELER = [
    "Tümü",
    "AKYURT", "ALTINDAĞ", "AYAŞ", "BALA", "BEYPAZARI",
    "ÇAMLIDERE", "ÇANKAYA", "ÇUBUK", "ELMADAĞ", "ETİMESGUT",
    "EVREN", "GÖLBAŞI", "GÜDÜL", "HAYMANA", "KAHRAMANKAZAN",
    "KALECİK", "KEÇİÖREN", "KIZILCAHAMAM", "MAMAK", "NALLIHAN",
    "POLATLI", "PURSAKLAR", "SİNCAN", "ŞEREFLİKOÇHİSAR", "YENİMAHALLE",
]


@st.cache_data(ttl=300)  # 5 dakika boyunca tekrar indirmeden aynı veriyi kullan
def veriyi_getir():
    """kesintiler.json dosyasını ve indirildiği saati döndürür. Sorun olursa hata fırlatır."""
    yanit = requests.get(JSON_ADRESI, timeout=20)
    yanit.raise_for_status()
    # İndirme saati sayfada "Son kontrol" olarak görünür
    return yanit.json(), datetime.now(TURKIYE_SAATI).strftime("%H:%M")


def ilce_adi(ad):
    """Ekranda gösterilecek ilçe adı: 'YENİMAHALLE' -> 'Yenimahalle' (mobil uygulamadaki gibi).
    Veride adlar büyük harfle duruyor; Python'un lower() fonksiyonu Türkçe İ/I
    harflerini bilmediği için onları elle çeviriyoruz."""
    if not ad or ad == "Tümü":
        return ad
    kucuk = ad.replace("İ", "i").replace("I", "ı").lower()
    ilk_harf = {"i": "İ", "ı": "I"}.get(kucuk[0], kucuk[0].upper())
    return ilk_harf + kucuk[1:]


def tarih_yaz(iso):
    """'2026-11-15T12:40:00' -> '15.11.2026 12:40'; bugün, yarın ya da dünse
    'Bugün 12:40' (mobil uygulamadaki gibi). Saat kısmı yoksa sadece tarih yazılır;
    tanımadığımız bir biçim gelirse sayfa çökmesin diye metni olduğu gibi gösteririz."""
    if not iso:
        return "Belirtilmemiş"
    tarih, _, saat = iso.partition("T")
    parcalar = tarih.split("-")
    if len(parcalar) != 3:
        return iso
    yil, ay, gun = parcalar
    if not saat:
        return f"{gun}.{ay}.{yil}"
    bugun = datetime.now(TURKIYE_SAATI).date()
    yakin_gun = {str(bugun - timedelta(days=1)): "Dün", str(bugun): "Bugün",
                 str(bugun + timedelta(days=1)): "Yarın"}.get(tarih)
    return f"{yakin_gun} {saat[:5]}" if yakin_gun else f"{gun}.{ay}.{yil} {saat[:5]}"


def dakika_sonra(iso):
    """'2026-11-15T12:40:00' (Türkiye saati) şu andan kaç dakika sonra? Geçmişteyse eksi.
    Tarih yoksa ya da okunamıyorsa None döner. Saat kısmı yoksa gece yarısı sayılır."""
    try:
        hedef = datetime.fromisoformat(iso).replace(tzinfo=TURKIYE_SAATI)
    except (TypeError, ValueError):
        return None
    return round((hedef - datetime.now(TURKIYE_SAATI)).total_seconds() / 60)


def sure_yaz(dakika):
    """45 -> '45 dk', 135 -> '2 saat 15 dk', 2879 -> '1 gün 23 saat' (mobil uygulamadaki gibi)."""
    if dakika < 60:
        return f"{dakika} dk"
    if dakika < 24 * 60:
        saat, kalan_dakika = divmod(dakika, 60)
        return f"{saat} saat {kalan_dakika} dk" if kalan_dakika else f"{saat} saat"
    gun, kalan = divmod(dakika, 24 * 60)
    kalan_saat = kalan // 60
    return f"{gun} gün {kalan_saat} saat" if kalan_saat else f"{gun} gün"


def ne_zaman_once(iso):
    """'2026-12-05T13:40:45+03:00' -> '3 saat önce' (bu tarihte saat dilimi yazıyor)."""
    try:
        zaman = datetime.fromisoformat(iso)
    except (TypeError, ValueError):
        return "bilinmiyor"
    if zaman.tzinfo is None:
        zaman = zaman.replace(tzinfo=TURKIYE_SAATI)
    dakika = round((datetime.now(TURKIYE_SAATI) - zaman).total_seconds() / 60)
    return "az önce" if dakika < 1 else f"{sure_yaz(dakika)} önce"


def basladi_mi(kesinti):
    """ASKİ planlı kesintileri saatinden önce de yayınlıyor; başladı mı?
    Başlangıç saati bilinmiyorsa kesinti listede olduğu için başlamış sayıyoruz."""
    dakika = dakika_sonra(kesinti.get("ariza_tarihi"))
    return dakika is None or dakika <= 0


def zaman_durumu(kesinti):
    """Süren ya da planlanan bir kesintinin durumunu tek cümleyle döndürür.
    İkinci değer True ise tahmini bitiş saati geçtiği hâlde kesinti hâlâ listede."""
    if not basladi_mi(kesinti):
        return f"{sure_yaz(dakika_sonra(kesinti['ariza_tarihi']))} sonra başlayacak", False
    bitis = dakika_sonra(kesinti.get("tamir_tarihi"))
    if bitis is None:
        return "Sürüyor, bitiş saati belirtilmemiş", False
    if bitis > 0:
        return f"Sürüyor, tahmini bitiş {sure_yaz(bitis)} sonra", False
    return "Tahmini bitiş saati geçti", True


def duz_metin(metin):
    """ASKİ'nin metnindeki *, _, $ gibi işaretler Streamlit'te biçim
    (kalın yazı, formül, "1. " ile başlayan satırda numaralı liste vb.)
    sanılmasın diye önlerine ters bölü koyar. Metin yoksa (None) boş metin döner."""
    if not metin:
        return ""
    for isaret in "\\`*_$#[]<>~|.-+":
        metin = metin.replace(isaret, "\\" + isaret)
    return metin


def kesinti_karti(kesinti, gecmis=False, ilce_goster=True):
    """Tek bir kesintiyi çerçeveli bir kutu içinde gösterir.
    gecmis=True ise (biten kesinti) zaman durumu satırı gösterilmez.
    ilce_goster=False ise ilçe adı yazılmaz: bir ilçe seçiliyken her kartta
    aynı ad tekrar ederdi."""
    with st.container(border=True):
        if ilce_goster:
            # h2 başlık: ekran okuyucular sayfa başlığından (h1) sonra seviye atlamasın.
            # anchor=False: başlığın yanında link ikonu çıkmasın.
            st.header(ilce_adi(kesinti.get("ilce")) or "İlçe belirtilmemiş", anchor=False)
        if gecmis:
            st.markdown(":gray-badge[Bitti]")  # biten kesintiyi süren kesintiden ayırır

        # Kartın asıl bilgisi: hangi mahalleler etkileniyor
        st.caption("Etkilenen yerler")
        etkilenen = duz_metin(kesinti.get("etkilenen_yerler")) or "Belirtilmemiş"
        st.markdown(f"**{etkilenen}**")
        kaynak = duz_metin(kesinti.get("kaynak"))
        if kaynak:
            st.caption(kaynak)

        if not gecmis:
            metin, gecikti = zaman_durumu(kesinti)
            # Gecikme kırmızıyla, diğer durumlar mavi kalın yazıyla
            st.markdown(f":red[**{metin}**]" if gecikti else f":blue[**{metin}**]")

        # İki satır; sonundaki iki boşluk + \n Markdown'da satır atlatır.
        # (Sütun kullanmadık: telefonda Streamlit sütunları alt alta dizip yer kaplıyor.)
        bitis_etiketi = "Bitiş (tahmini)" if gecmis else "Tahmini tamir"
        st.markdown(f"**Arıza:** {tarih_yaz(kesinti.get('ariza_tarihi'))}  \n"
                    f"**{bitis_etiketi}:** {tarih_yaz(kesinti.get('tamir_tarihi'))}")

        # ASKİ'nin açıklaması çoğu zaman kalıp cümleler; kapalı bir kutuda duruyor
        with st.expander("Detay"):
            st.markdown(duz_metin(kesinti.get("detay")) or "Belirtilmemiş")


def liste_goster(kesintiler, bos_mesaj, gecmis=False, ilce_goster=True):
    """Kesinti listesini ya da liste boşsa bilgi mesajını gösterir.
    bos_mesaj None ise boş listede hiçbir şey yazılmaz."""
    if not kesintiler and bos_mesaj:
        st.info(bos_mesaj)
    for kesinti in kesintiler:
        kesinti_karti(kesinti, gecmis, ilce_goster)


st.set_page_config(page_title="ASKİ Su Kesintileri", page_icon="💧")
# Streamlit'in varsayılanlarına birkaç küçük düzeltme:
# - sayfa üstündeki büyük boşluk küçülsün (GES projesindeki gibi)
# - telefonda sayfa başlığı tek satıra sığsın, kart başlıkları (h2) küçük kalsın
# - soluk alt yazılar (caption) okunur olsun: 5,4:1 kontrast
# - telefonda ilçe kutusu ile Yenile butonu alt alta düşmesin
st.html("""<style>
[data-testid='stMainBlockContainer'] { padding-top: 2.5rem; }
h1 { font-size: 2rem !important; }
[data-testid='stHeading'] h2 { font-size: 1.25rem !important; padding: 0.25rem 0 0 !important; }
[data-testid='stCaptionContainer'] { color: #5b6470 !important; opacity: 1 !important; }
p { text-wrap: pretty; }  /* paragrafın son satırında tek kelime kalmasın */
@media (max-width: 640px) {
  [data-testid='stHorizontalBlock'] { flex-wrap: nowrap !important; }
  [data-testid='stColumn'] { min-width: 0 !important; }
}
</style>""")
st.title("ASKİ Su Kesintileri")

# --- Veriyi indir ---
# Başarılı her indirmeyi sakla; sonra indirme başarısız olursa en son listeyi gösteririz.
try:
    veri, son_kontrol = veriyi_getir()
    st.session_state["son_veri"] = (veri, son_kontrol)
except (requests.RequestException, ValueError):
    if "son_veri" in st.session_state:
        veri, son_kontrol = st.session_state["son_veri"]
        st.warning("Liste şu an güncellenemedi; en son alınan liste gösteriliyor.")
    else:
        st.error("Kesinti listesi şu an alınamadı. Biraz sonra tekrar dene. "
                 "Güncel resmî liste: [aski.gov.tr](https://www.aski.gov.tr/tr/Kesinti.aspx)")
        if st.button("Tekrar dene"):
            st.cache_data.clear()
            st.rerun()
        st.stop()  # sayfanın geri kalanını çizme

# --- İlçe seçimi ---
# Seçilen ilçe adres çubuğunda (?ilce=MAMAK) tutulur; sayfayı yer imine
# eklersen ya da linki paylaşırsan aynı ilçe açılır.
kayitli_ilce = st.query_params.get("ilce", "Tümü")
if kayitli_ilce not in ILCELER:
    kayitli_ilce = "Tümü"

def ilce_kesinti_sayisi(ad):
    """İlçe listesinde adın yanında gösterilecek güncel kesinti sayısı."""
    if ad == "Tümü":
        return len(veri["kesintiler"])
    return len([kesinti for kesinti in veri["kesintiler"] if kesinti.get("ilce") == ad])


def ilce_etiketi(ad):
    """'YENİMAHALLE' -> 'Yenimahalle (2)'; kesinti yoksa sadece ad.
    Böylece hangi ilçede kesinti olduğu seçmeden görünür."""
    sayi = ilce_kesinti_sayisi(ad)
    return f"{ilce_adi(ad)} ({sayi})" if sayi else ilce_adi(ad)


sol, sag = st.columns([3, 1], vertical_alignment="bottom")
ilce = sol.selectbox("İlçe", ILCELER, index=ILCELER.index(kayitli_ilce),
                     format_func=ilce_etiketi, placeholder="İlçe seç")
st.query_params["ilce"] = ilce
if sag.button("Yenile", use_container_width=True):
    st.cache_data.clear()  # 5 dakikayı beklemeden GitHub'dan yeniden indir
    st.session_state["yenilendi"] = True  # sayfa yeniden çizilince bildirim çıksın
    st.rerun()
if st.session_state.pop("yenilendi", False):
    st.toast("Liste yenilendi")

guncelleme = veri.get("guncelleme")
if guncelleme:
    st.caption(f"Liste son değişti: {ne_zaman_once(guncelleme)} ({tarih_yaz(guncelleme)}) · "
               f"Son kontrol: {son_kontrol}")


def ilceye_gore(liste):
    """Listeyi seçili ilçeye göre süzer."""
    if ilce == "Tümü":
        return liste
    return [kesinti for kesinti in liste if kesinti.get("ilce") == ilce]


def yeniye_gore_sirala(liste):
    """En yeni kesinti en üstte. ASKİ'nin sayfadaki sırası karışık; tarihler
    '2026-12-05T09:40:00' biçiminde olduğu için metin olarak sıralamak yeterli.
    Tarihi olmayan kesintiler en alta düşer."""
    return sorted(liste, key=lambda kesinti: kesinti.get("ariza_tarihi") or "", reverse=True)


su_anki = yeniye_gore_sirala(ilceye_gore(veri["kesintiler"]))
# Eski biçimdeki dosyada geçmiş olmayabilir; o zaman boş liste
biten = yeniye_gore_sirala(ilceye_gore(veri.get("gecmis", [])))

# --- Tek satırlık cevap: seçili ilçede şu an kesinti var mı? ---
# ("ilçesinde" dedik; "Mamak'ta / Çankaya'da" gibi ek, ilçeye göre değişirdi.)
baslamis_sayisi = len([kesinti for kesinti in su_anki if basladi_mi(kesinti)])
planli_sayisi = len(su_anki) - baslamis_sayisi
yer = "Ankara genelinde" if ilce == "Tümü" else f"{ilce_adi(ilce)} ilçesinde"
if baslamis_sayisi > 0:
    durum_metni = f"{yer} şu an {baslamis_sayisi} su kesintisi var"
else:
    durum_metni = f"{yer} şu an su kesintisi yok"
if planli_sayisi > 0:
    durum_metni += f", {planli_sayisi} kesinti planlandı"
# Turuncu kutu = kesinti var, yeşil kutu = yok
if baslamis_sayisi > 0:
    st.warning(durum_metni)
else:
    st.success(durum_metni)

# --- Şu an / Geçmiş sekmeleri ---
sekme_simdi, sekme_gecmis = st.tabs([f"Şu an ({len(su_anki)})", f"Geçmiş ({len(biten)})"])
with sekme_simdi:
    # Boşsa bir şey yazmıyoruz: cevap zaten yukarıdaki kutuda
    liste_goster(su_anki, None, ilce_goster=(ilce == "Tümü"))
with sekme_gecmis:
    # Geçmiş 100'ü aşabiliyor; hepsini birden çizmek yerine 10'ar 10'ar gösteriyoruz.
    # Kaç tanesinin açık olduğu, sayfa yeniden çizilince unutulmasın diye session_state'te.
    if "gecmis_sayisi" not in st.session_state:
        st.session_state["gecmis_sayisi"] = GECMIS_ADIM
    gorunen = biten[:st.session_state["gecmis_sayisi"]]
    liste_goster(gorunen, "Son 90 günde biten kesinti yok." if ilce == "Tümü"
                 else "Bu ilçede son 90 günde biten kesinti yok.",
                 gecmis=True, ilce_goster=(ilce == "Tümü"))
    kalan = len(biten) - len(gorunen)
    if kalan > 0 and st.button(f"Daha fazla göster ({kalan} kesinti daha)"):
        st.session_state["gecmis_sayisi"] += GECMIS_ADIM
        st.rerun()

# Link caption'ın içinde olunca soluklaşıp okunmuyordu; ayrı satırda, tam renkli
st.caption("Veriler ASKİ'nin sitesinden otomatik alınıyor ve gecikmeli olabilir.")
st.markdown("[Güncel resmî liste: aski.gov.tr](https://www.aski.gov.tr/tr/Kesinti.aspx)")
