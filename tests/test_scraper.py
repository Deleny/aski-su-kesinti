"""scraper.py için testler. Çalıştırmak için: python -m unittest discover tests"""

import contextlib
import io
import sys
import unittest
from pathlib import Path
from unittest import mock

import requests

KLASOR = Path(__file__).parent
sys.path.insert(0, str(KLASOR.parent))

import scraper  # noqa: E402


def ornek(ad):
    return (KLASOR / "ornekler" / ad).read_text(encoding="utf-8")


class SessizTest(unittest.TestCase):
    def setUp(self):
        # Testlerin bastığı "::warning::" satırları Actions'ta gerçek uyarı gibi
        # görünmesin diye ekrana yazılanları yut
        yut = contextlib.redirect_stdout(io.StringIO())
        yut.__enter__()
        self.addCleanup(yut.__exit__, None, None, None)


class KesintileriAyiklaTesti(SessizTest):
    def test_kesinti_yoksa_bos_liste(self):
        # ASKİ'nin gerçek "Kesinti Bulunamadı" sayfası hata değil, boş liste vermeli
        self.assertEqual(scraper.kesintileri_ayikla(ornek("kesinti_yok.html")), [])

    def test_bos_kart_panel_disindaysa_da_atlanir(self):
        # Panelin id'si değişse bile "Kesinti Bulunamadı" kartı kesinti sayılmamalı
        html = ornek("kesinti_yok.html").replace('id="PnlArizaYok"', 'id="BaskaAd"')
        self.assertEqual(scraper.kesintileri_ayikla(html), [])

    def test_tek_kesinti_okunur(self):
        kesintiler = scraper.kesintileri_ayikla(ornek("tek_kesinti.html"))
        self.assertEqual(len(kesintiler), 1)
        kesinti = kesintiler[0]
        self.assertEqual(kesinti["ilce"], "AYAŞ")
        self.assertEqual(kesinti["kaynak"], "Arıza Kaynaklı")
        self.assertEqual(kesinti["ariza_tarihi"], "2026-12-09T08:00:00")
        self.assertEqual(kesinti["tamir_tarihi"], "2026-12-09T12:00:00")
        self.assertEqual(kesinti["etkilenen_yerler"], "Ayaş Başbereket Mahallesi.")

    def test_okunamayan_kart_hala_hata_verir(self):
        # Sayfa yapısı gerçekten değişirse sessizce boş liste dönmemeli
        html = ornek("tek_kesinti.html").replace("<p>", "<div>").replace("</p>", "</div>")
        with self.assertRaises(ValueError):
            scraper.kesintileri_ayikla(html)


class MetinDuzeltmeTesti(unittest.TestCase):
    def test_kazan_kahramankazan_olur(self):
        # ASKİ eski adı yazıyor; uygulamadaki ilçe listesinde KAHRAMANKAZAN var
        self.assertEqual(scraper.ilce_normalize("KAZAN"), "KAHRAMANKAZAN")

    def test_yerlerdeki_virgul_ve_bastaki_isaret_duzelir(self):
        # Örnekler ASKİ'nin gerçekten yazdığı metinlerden
        self.assertEqual(scraper.yerleri_duzelt(": Ahimesut Mahallesi Bir Kısmı"),
                         "Ahimesut Mahallesi Bir Kısmı")
        self.assertEqual(scraper.yerleri_duzelt("Etlik,Güzelyurt"), "Etlik, Güzelyurt")
        self.assertEqual(scraper.yerleri_duzelt("SARAY , ORHANİYE ,GİMAT CADDESİ"),
                         "SARAY, ORHANİYE, GİMAT CADDESİ")


class MainTesti(SessizTest):
    def test_baglanti_zaman_asimi_hata_vermez(self):
        # Runner yurt dışından çıkıyorsa çalışma düşmemeli, dosyalara dokunulmamalı
        with mock.patch.object(scraper, "sayfayi_indir",
                               side_effect=requests.ConnectTimeout("zaman aşımı")), \
             mock.patch.object(scraper, "veritabanini_guncelle") as guncelle, \
             mock.patch.object(scraper, "json_yaz") as yaz:
            scraper.main()
        guncelle.assert_not_called()
        yaz.assert_not_called()

    def test_diger_indirme_hatalari_dusurur(self):
        with mock.patch.object(scraper, "sayfayi_indir",
                               side_effect=requests.HTTPError("500")):
            with self.assertRaises(SystemExit):
                scraper.main()


if __name__ == "__main__":
    unittest.main()
