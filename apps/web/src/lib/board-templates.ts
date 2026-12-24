import type { BoardNote } from './api';

export interface BoardTemplate {
  id: string;
  name: string;
  description: string;
  defaultTitle: string;
  notes: BoardNote[];
}

export const BOARD_TEMPLATES: BoardTemplate[] = [
  {
    id: 'blank',
    name: 'Пустая доска',
    description: 'Чистый бесконечный холст без заготовок',
    defaultTitle: 'Новое расследование',
    notes: [],
  },
  {
    id: 'domain-phishing',
    name: 'Домен / Фишинг',
    description: 'Чек-лист анализа инфраструктуры, TLS, трекеров и угроз',
    defaultTitle: 'Расследование домена',
    notes: [
      {
        id: 'tpl-dom-1',
        title: 'Чек-лист: Инфраструктура домена',
        body: '1. DNS (A/AAAA/MX/NS/CAA/DMARC)\n2. WHOIS + RDAP (даты, регистратор)\n3. SSL/TLS SAN-домены + crt.sh\n4. Скриншот + Tech Stack & Трекеры (GA/YM/AdSense)\n5. GeoIP + VPN/Tor + DNSBL + Порты (Nmap)\n6. Threat Intel (urlscan / URLhaus) + Wayback',
        x: 80,
        y: 80,
        color: 'blue',
      },
    ],
  },
  {
    id: 'crypto-tracing',
    name: 'Крипто-трейсинг',
    description: 'Шаблон расследования транзакций BTC / ETH / TRON / SOL / LTC',
    defaultTitle: 'Крипто-расследование',
    notes: [
      {
        id: 'tpl-cry-1',
        title: 'Чек-лист: Трейсинг кошелька',
        body: '1. Добавить целевой кошелёк (BTC/ETH/TRON/SOL/LTC/DOGE)\n2. Запустить Crypto Explorer — выгрузить контрагентов\n3. Разметить кластеры: Входящие / Целевой / Вывод на биржи\n4. Зафиксировать ключевые TXID и суммы в заметках\n5. Сохранить снимок версии и выгрузить Markdown/STIX 2.1',
        x: 80,
        y: 80,
        color: 'amber',
      },
    ],
  },
  {
    id: 'socmint-person',
    name: 'Профиль человека (SOCMINT)',
    description: 'Поиск по никам (35 платформ), почтам, GitHub и EXIF-фото',
    defaultTitle: 'SOCMINT профиль',
    notes: [
      {
        id: 'tpl-soc-1',
        title: 'Чек-лист: SOCMINT-разведка',
        body: '1. Никнейм → Username SOCMINT (35 платформ) + alias-пивот\n2. GitHub Commit Email Finder → связанные Email\n3. Email → Gravatar + MX/SPF/DMARC + Email-to-Username\n4. Телефон → E.164 + Telegram / WhatsApp / Viber\n5. Фото/документы → перетащить на доску (EXIF GPS + Reverse Image)',
        x: 80,
        y: 80,
        color: 'emerald',
      },
    ],
  },
];
