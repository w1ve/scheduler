/** Station statuses (docs/DESIGN.md section 7) with labels in every UI language. */

export const STATUS_KEYS = ['available', 'radio_down', 'power_off', 'off_notice'];

export const STATUS_LABELS = {
  available: {
    en: 'Available, check internet',
    fr: 'Disponible, vérifiez la connexion Internet',
    de: 'Verfügbar, Internetverbindung prüfen',
    it: 'Disponibile, controlla la connessione internet',
    es: 'Disponible, compruebe la conexión a internet',
    pt: 'Disponível, verifique a internet',
    nl: 'Beschikbaar, controleer de internetverbinding',
    da: 'Ledig, tjek internet',
    sv: 'Tillgänglig, kontrollera internet',
    fi: 'Käytettävissä, tarkista internet',
    hr: 'Dostupna, provjerite internet',
    el: 'Διαθέσιμο, ελέγξτε το διαδίκτυο',
    ja: '利用可能(インターネット接続をご確認ください)',
    zh: '可用，请检查网络连接',
  },
  radio_down: {
    en: 'Radio Down',
    fr: 'Radio en panne',
    de: 'Funkgerät ausgefallen',
    it: 'Radio non funzionante',
    es: 'Radio averiada',
    pt: 'Rádio com defeito',
    nl: 'Radio buiten werking',
    da: 'Radio nede',
    sv: 'Radion nere',
    fi: 'Radio ei toimi',
    hr: 'Radio ne radi',
    el: 'Ο πομποδέκτης είναι εκτός λειτουργίας',
    ja: '無線機停止中',
    zh: '电台故障',
  },
  power_off: {
    en: 'Power Off',
    fr: 'Hors tension',
    de: 'Strom aus',
    it: 'Alimentazione spenta',
    es: 'Sin alimentación',
    pt: 'Desligada',
    nl: 'Stroom uit',
    da: 'Slukket',
    sv: 'Strömmen av',
    fi: 'Virta pois',
    hr: 'Napajanje isključeno',
    el: 'Χωρίς ρεύμα',
    ja: '電源オフ',
    zh: '电源已关闭',
  },
  off_notice: {
    en: 'Off until further notice',
    fr: "Hors service jusqu'à nouvel ordre",
    de: 'Bis auf Weiteres außer Betrieb',
    it: 'Spento fino a nuovo avviso',
    es: 'Apagado hasta nuevo aviso',
    pt: 'Fora do ar até novo aviso',
    nl: 'Uit tot nader order',
    da: 'Lukket indtil videre',
    sv: 'Avstängd tills vidare',
    fi: 'Pois käytöstä toistaiseksi',
    hr: 'Izvan pogona do daljnjega',
    el: 'Εκτός λειτουργίας μέχρι νεωτέρας',
    ja: '追ってお知らせするまで停止',
    zh: '停用，直至另行通知',
  },
};

export const isStatus = (v) => typeof v === 'string' && STATUS_KEYS.includes(v);

export function statusLabel(key, lang = 'en') {
  const row = STATUS_LABELS[key];
  if (!row) return null;
  return row[lang] ?? row.en;
}
