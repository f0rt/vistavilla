import { SITE_CONFIG } from './config.js';
import { formatEur, parseIsoDate } from './pricing.js';

export const GALLERY_PHOTOS = [
  {
    id: 'living-room',
    full: 'img/living-room.webp',
    thumb: 'img/thumbs/living-room.webp',
    roomBg: 'Дневна',
    roomEn: 'Living room',
    captionBg: 'Просторна дневна с дървен таван, голям ъглов диван и телевизор',
    captionEn: 'Spacious living room with exposed timber ceiling, corner sofa and TV',
  },
  {
    id: 'balcony',
    full: 'img/balcony-enhanced.jpg',
    thumb: 'img/thumbs/balcony.webp',
    roomBg: 'Балкон',
    roomEn: 'Balcony',
    captionBg: 'Тераса с мека мебел и панорамна гледка към Пирин и гората',
    captionEn: 'Balcony with lounge seating and panoramic views of Pirin and the pine forest',
  },
  {
    id: 'bedroom-1',
    full: 'img/bedroom-1.webp',
    thumb: 'img/thumbs/bedroom-1.webp',
    roomBg: 'Спалня 1',
    roomEn: 'Bedroom 1',
    captionBg: 'Първа спалня със super king size легло и излаз към самостоятелен балкон',
    captionEn: 'Bedroom 1 with a super king size bed and private balcony access',
  },
  {
    id: 'bathroom',
    full: 'img/bathroom.webp',
    thumb: 'img/thumbs/bathroom.webp',
    roomBg: 'Баня',
    roomEn: 'Bathroom',
    captionBg: 'Модерна баня с душ кабина, масажен душ и осветено огледало с отопление',
    captionEn: 'Modern bathroom with walk-in massage shower and heated illuminated mirror',
  },
  {
    id: 'bedroom-2',
    full: 'img/bedroom-2-enhanced.jpg',
    thumb: 'img/thumbs/bedroom-2.webp',
    roomBg: 'Спалня 2',
    roomEn: 'Bedroom 2',
    captionBg: 'Втора спалня със super king size легло и две разтегателни детски легла',
    captionEn: 'Bedroom 2 with a super king size bed and two pull-out children’s beds',
  },
  {
    id: 'living-room-fireplace',
    full: 'img/living-room-fireplace-enhanced.jpg',
    thumb: 'img/thumbs/living-room-fireplace.webp',
    roomBg: 'Дневна и камина',
    roomEn: 'Living room & fireplace',
    captionBg: 'Дневна с каменна камина и френски прозорци с гледка към планината',
    captionEn: 'Living room with stone fireplace and floor-to-ceiling mountain windows',
  },
  {
    id: 'kitchen',
    full: 'img/kitchen-enhanced.jpg',
    thumb: 'img/thumbs/kitchen.webp',
    roomBg: 'Кухня и трапезария',
    roomEn: 'Kitchen & dining',
    captionBg: 'Напълно оборудвана кухня с индукционни котлони, фурна и голяма дървена маса',
    captionEn: 'Fully equipped kitchen with induction hob, oven and large timber dining table',
  },
  {
    id: 'hero',
    full: 'img/villa-facade.webp',
    thumb: 'img/thumbs/villa-facade.webp',
    roomBg: 'Екстериор',
    roomEn: 'Exterior',
    captionBg: 'Дървената фасада на Vista Villa, к-с Катарино',
    captionEn: 'Timber facade of Vista Villa in Katarino',
  },
  {
    id: 'bedroom-1-alt',
    full: 'img/bedroom-1-alt.webp',
    thumb: 'img/thumbs/bedroom-1-alt.webp',
    roomBg: 'Спалня 1',
    roomEn: 'Bedroom 1',
    captionBg: 'Първа спалня с голям гардероб и уютно осветление',
    captionEn: 'Bedroom 1 featuring a full-size wardrobe and warm timber ceiling',
  },
  {
    id: 'bedroom-2-alt',
    full: 'img/bedroom-2-alt.webp',
    thumb: 'img/thumbs/bedroom-2-alt.webp',
    roomBg: 'Спалня 2',
    roomEn: 'Bedroom 2',
    captionBg: 'Втора спалня — кът за почивка и достатъчно място за багаж',
    captionEn: 'Bedroom 2 showing sleeping area and storage for family luggage',
  },
  {
    id: 'pirin-winter-sun',
    full: 'img/pirin-winter-sun.webp',
    thumb: 'img/thumbs/pirin-winter-sun.webp',
    roomBg: 'Гледка зиме',
    roomEn: 'Winter view',
    captionBg: 'Слънчева зимна панорама към заснежените върхове на Пирин от вилата',
    captionEn: 'Sunny winter panorama of the snow-capped Pirin peaks from the villa',
  },
  {
    id: 'pirin-winter-morning',
    full: 'img/pirin-winter-morning-enhanced.jpg',
    thumb: 'img/thumbs/pirin-winter-morning.webp',
    roomBg: 'Утрин в Пирин',
    roomEn: 'Morning over Pirin',
    captionBg: 'Утринна светлина над боровите гори и Пирин',
    captionEn: 'Early morning light over the pine forest and Pirin',
  },
  {
    id: 'pirin-snow',
    full: 'img/pirin-snow.webp',
    thumb: 'img/thumbs/pirin-snow.webp',
    roomBg: 'Зимна гледка',
    roomEn: 'Winter view',
    captionBg: 'Зимна приказка около вилата след пресен снеговалеж',
    captionEn: 'Fresh snow over the garden and surrounding pine forest',
  },
  {
    id: 'villa-autumn',
    full: 'img/villa-autumn.webp',
    thumb: 'img/thumbs/villa-autumn.webp',
    roomBg: 'Вилата през есента',
    roomEn: 'Villa in autumn',
    captionBg: 'Vista Villa сред есенните багри на Пирин и зелена поляна',
    captionEn: 'Vista Villa nestled among autumn foliage and pine trees',
  },
  {
    id: 'pirin-autumn',
    full: 'img/pirin-autumn.webp',
    thumb: 'img/thumbs/pirin-autumn.webp',
    roomBg: 'Есенна панорама',
    roomEn: 'Autumn panorama',
    captionBg: 'Есенна гледка от балкона към планината и двора',
    captionEn: 'Autumn view from the balcony toward Pirin and the garden',
  },
];

export const TRANSLATIONS = {
  bg: {
    metaTitle: 'Vista Villa — Планинска вила до Разлог и Банско',
    metaDescription:
      'Самостоятелна планинска вила за до 8 гости (4 възрастни + 4 деца), местност Катарино, до Разлог и Банско. Камина, гледка към Пирин, 100 Mbps Wi-Fi. Директни резервации от €300/нощ.',
    skipToContent: 'Към съдържанието',

    // Navigation
    navGallery: 'Снимки',
    navVilla: 'Вилата',
    navAmenities: 'Удобства',
    navRooms: 'Стаи',
    navPrices: 'Цени',
    navLocation: 'Локация',
    navContact: 'Контакт',
    ctaCheckDates: 'Провери дати',
    ctaCheckDatesMiryana: 'Провери дати с Миряна',
    ctaCheckDatesShort: 'Провери дати',
    locationTagline: 'КАТАРИНО · ПИРИН',
    heroBrandTitle: 'Vista Villa',
    bookingEyebrow: 'ДИРЕКТНА РЕЗЕРВАЦИЯ',
    futureRateNote: 'от 01.02.2027: €350',
    heroFromNight: '/ нощ · директна резервация',
    heroPromoBadge: 'Промо до 31.01',
    promoRemoveLabel: 'Премахни промо кода',
    promoVista10Pill: 'Код VISTA10 (−10%)',
    promoWeeklyPill: 'Седмична −15%',
    promoMonthlyPill: 'Месечна −30%',
    discountWeeklyLine: 'Седмична −15%',
    discountMonthlyLine: 'Месечна −30%',
    discountVista10Line: 'Код VISTA10 (−10%)',
    promoNonStackNotice15: 'Вече е приложена по-голяма отстъпка (−15%)',
    promoNonStackNotice30: 'Вече е приложена по-голяма отстъпка (−30%)',
    themeLightLabel: 'Светла',
    themeDarkLabel: 'Тъмна',
    microReplyNote: 'Отговор лично до 2 ч · без такси',
    promoLabel: 'Промо код',
    promoApply: 'Приложи',
    promoInvalid: 'Невалиден промо код',
    promoApplied: 'Промо код (−{pct}%)',
    mosaicTitle: 'Усетете вилата',
    mosaicBalcony: 'Балконът към Пирин',
    mosaicBedroom: 'Топла спалня',
    mosaicKitchen: 'Кухня',
    mosaicWinter: 'Зимен Пирин',
    ratesTitle: 'Седмица или месец?',
    rateWeekLabel: 'Седмица · 7 нощи (−15%)',
    rateWeekFuture: 'от 01.02: €2\u00A0082,50 · €255/нощ до 31.01',
    rateMonthLabel: 'Месец · 30 нощи (−30%)',
    rateMonthFuture: 'от 01.02: €7\u00A0350 · €210/нощ до 31.01',
    hostSectionTitle: 'Домакин',
    houseRulesTitle: 'Правила',
    datePickPlaceholder: 'Изберете',
    datePickerPrevMonth: 'Предишен месец',
    datePickerNextMonth: 'Следващ месец',
    phoneShowBtn: 'Покажи телефона',
    hostCardSub: 'Отговаря лично · BG, EN',
    hostRuleNoPets: 'Без любимци',
    hostRuleNoSmoke: 'Без пушене',
    hostRuleNoParty: 'Без партита',
    tileBedrooms: '2 спални',
    tileGuests: 'до 8 гости',
    tileFireplace: 'Камина',
    tileFireplaceSub: 'в дневната',
    tilePoolDist: '100–120 м',
    tilePoolSub: 'до басейни и СПА',
    tileBalcony: 'Балкон',
    tileBalconySub: 'гледка към Пирин',
    tileEv: 'EV зарядна',
    tileEvSub: 'за електромобил',
    tileWifiSub: '100 Mbps',

    // Hero
    heroH1: 'Планинска вила\nс гледка към Пирин',
    heroValue: `к-с Катарино, до Банско · до ${SITE_CONFIG.property.maxGuests} гости`,
    chipBedrooms: '2 спални',
    chipArea: `${SITE_CONFIG.property.areaSqm} кв.м`,
    chipWifi: 'Wi-Fi 100 Mbps',

    // Booking card / calculator
    labelCheckin: 'Пристигане',
    labelCheckout: 'Заминаване',
    labelGuests: 'Гости',
    labelAdults: 'Възрастни',
    labelChildren: 'Деца',
    adultsHint: `До ${SITE_CONFIG.property.maxAdults} възрастни`,
    childrenHint: `До ${SITE_CONFIG.property.maxChildren} деца`,
    guestDone: 'Готово',
    priceFromLabel: 'от',
    perNightShort: '/ нощ',
    perNightWord: 'нощ',
    nightsSingular: 'нощ',
    nightsPlural: 'нощи',
    nightsStaySingular: 'нощувка',
    nightsStayPlural: 'нощувки',
    totalFor: 'Общо за',
    stayTotalLabel: 'Сума',
    bookingPromoNeedMinNights: 'Промото изисква минимум {nights} нощувки',
    bookingLeadNote: 'Резервации поне {days} дни преди пристигане',
    bookingPromoTitle: 'Празнична промоция',
    bookingPromoLineLabel: 'Празнична промоция',
    bookingPromoDescriptionStacks:
      '−{perNight}/нощ, резервирайте до {until}, минимум {minNights} нощувки. Комбинира се със седмични и месечни отстъпки и код VISTA10.',
    bookingPromoDescriptionNoStacks:
      '−{perNight}/нощ, резервирайте до {until}, минимум {minNights} нощувки.',
    totalLabel: 'Общо',
    selectDatesPrompt: 'Изберете дати за точна цена',
    availabilityPromise: `Потвърждаваме наличността ${SITE_CONFIG.host.replyTimeBg}`,
    directNoFeeNote: 'Директно запитване · Без такси на платформи',
    rateSplitNote: 'Включва промяната на тарифата от 1 февруари 2027 г.',
    checkPriceTitle: 'Провери цена',
    sendRequestBtn: 'Изпрати запитване',
    replyPromiseFooter: `Ще ви отговорим ${SITE_CONFIG.host.replyTimeBg}`,

    // Highlights
    hlView: 'Гледка към Пирин',
    hlFireplace: 'Камина',
    hlWifi: 'Wi-Fi 100 Mbps',
    hlGuests: `До ${SITE_CONFIG.property.maxGuests} гости`,

    // Gallery
    galleryTitle: 'Галерия',
    galleryAllBtn: 'Всички 15 снимки',
    lightboxClose: 'Затвори галерията',
    lightboxPrev: 'Предишна снимка',
    lightboxNext: 'Следваща снимка',

    // Villa & Facts
    villaTitle: 'Вилата',
    villaLead:
      'Самостоятелна планинска вила за до 8 души с камина, панорама към Пирин и бърз интернет — разположена на тихо място в местност Катарино, между Разлог и Банско.',
    villaP1:
      'Vista Villa съчетава уюта на естественото дърво и камък с модерен комфорт — подходяща за семейства, две двойки с деца или по-дълъг престой за дистанционна работа сред планината.',
    villaP2:
      'Разпределение за спане: 2 просторни спални, всяка с голямо легло (super king size) и 2 разтегателни детски легла — общо до 4 възрастни и 4 деца.',
    factAreaLabel: 'Площ',
    factAreaValue: `${SITE_CONFIG.property.areaSqm} кв.м`,
    factBedroomsLabel: 'Спални',
    factBedroomsValue: '2 спални',
    factGuestsLabel: 'Гости',
    factGuestsValue: '4 възрастни + 4 деца',
    factAcLabel: 'Климатизация',
    factAcValue: '3 климатика',
    factLaundryLabel: 'Пералня',
    factLaundryValue: 'Пералня + сушилня',
    factWifiLabel: 'Интернет',
    factWifiValue: '100 Mbps Wi-Fi',

    // Amenities (6-icon grid)
    amenitiesTitle: 'Удобства',
    amAc: 'Климатик',
    amWasher: 'Пералня',
    amWifi: 'Wi-Fi',
    amFireplace: 'Камина',
    amKitchen: 'Кухня',
    amView: 'Гледка',

    // Rooms (all 6 stacked)
    roomsTitle: 'Стаи',
    roomsIntro:
      'Всички помещения на едно място — просторна дневна с кухня, две спални, модерна баня и балкон с гледка към Пирин.',
    rooms: [
      {
        photoIndex: 5,
        img: 'img/thumbs/living-room-fireplace.webp',
        title: 'Дневна',
        desc: 'Светло пространство с дизайнерски мебели от дърво, каменна камина и високи прозорци към Пирин.',
        tags: ['Камина на дърва', 'Панорамна гледка'],
      },
      {
        photoIndex: 2,
        img: 'img/thumbs/bedroom-1.webp',
        title: 'Спалня 1',
        desc: 'Просторна спалня със super king size легло, две детски разтегателни легла и голям гардероб.',
        tags: ['Самостоятелен балкон', 'До 2 възрастни + 2 деца'],
      },
      {
        photoIndex: 4,
        img: 'img/thumbs/bedroom-2.webp',
        title: 'Спалня 2',
        desc: 'Уютна спалня със super king size легло, две детски разтегателни легла и просторен гардероб.',
        tags: ['До 2 възрастни + 2 деца', 'Голям гардероб'],
      },
      {
        photoIndex: 6,
        img: 'img/thumbs/kitchen.webp',
        title: 'Кухня',
        desc: 'Напълно оборудван кухненски бокс с индукционни котлони, фурна и голяма дървена маса за хранене.',
        tags: ['Индукционни котлони и фурна', 'Голяма трапезна маса'],
      },
      {
        photoIndex: 3,
        img: 'img/thumbs/bathroom.webp',
        title: 'Баня',
        desc: 'Модерна баня с добре усвоено пространство, душ кабина с масажен душ и голямо огледало с осветление и отопление.',
        tags: ['Масажен душ', 'Огледало с отопление'],
      },
      {
        photoIndex: 1,
        img: 'img/thumbs/balcony.webp',
        title: 'Балкон',
        desc: 'Големият балкон е отлично място за сутрешно кафе с мека външна мебел и панорамна гледка към Пирин.',
        tags: ['Мека външна мебел', 'Гледка към Пирин'],
      },
    ],

    // Prices & Rules
    pricesTitle: 'Цени и условия',
    pricesIntro:
      'Ясни цени за цялата вила (до 8 гости), без скрити комисиони от платформи. Изберете дати, за да видите общата сума.',
    tierCurrentBadge: 'До 31 януари 2027 г.',
    tierNextBadge: 'От 1 февруари 2027 г.',
    tierNightlyLabel: 'Нощувка',
    tierWeeklyLabel: 'Седмичен престой (7 нощи)',
    tierMonthlyLabel: 'Месечен престой (30 нощи)',
    tierChangeNotice:
      'От 1 февруари 2027 г. нощувката става €350 (седмично €2\u00A0450, месечно €10\u00A0500). При престой, който обхваща и двата периода, калкулаторът изчислява всяка нощ по точната ѝ тарифа.',
    calcTitle: 'Калкулатор за престоя',
    calcSubtitle: 'Без календар за заетост — въведете желаните дати, а домакинът ще потвърди лично.',
    rulesTitle: 'Правила и удобства на престоя',
    rulesKnownTitle: 'Основни правила',
    rulesKnown: [
      'Капацитет: до 8 гости (максимум 4 възрастни и 4 деца в 2 спални)',
      'Без домашни любимци',
      'Без тютюнопушене в помещенията',
      'Без партита и шумни събирания',
      'Зарядна станция за електромобил (EV charger)',
      'Камина, 3 климатика, пералня и сушилня, 100 Mbps Wi-Fi',
    ],
    rulesDetailsTitle: 'Допълнителни условия (потвърждават се при запитване)',
    rulesDetails: [
      'Минимален престой, часове за настаняване и напускане',
      'Депозит, условия за анулация и крайно почистване',
      'Туристически данък, начин на плащане, фактура и паркиране',
    ],
    directTitle: 'Защо да резервирате директно',
    directPoints: [
      {
        title: 'Говорите директно с домакина',
        text: 'Миряна отговаря лично на всички въпроси за вилата, настаняването и района.',
      },
      {
        title: 'Бърз личен отговор',
        text: `Потвърждаваме наличността и точната сума ${SITE_CONFIG.host.replyTimeBg}.`,
      },
      {
        title: 'Без комисиони на платформи',
        text: 'Плащате директната цена на собственика без надценки от посредници.',
      },
    ],

    // Location
    locationTitle: 'Локация',
    locationSubtitle: 'Адрес: к-с Катарино, общ. Разлог (на 9,5 км от Банско). Частна вила, разположена на територията на комплекса — отделен имот, не е част от официалния хотел.',
    openGoogleMaps: 'Отвори в Google Maps',
    openGoogleDirections: 'Упътване',
    opensInNewTab: 'отваря се в нов раздел',
    mapEmbedTitle: 'Vista Villa на картата — Катарино',
    nearbyHeading: 'В близост до вилата',
    locationChips: [
      { place: 'СПА зона', dist: '100 м' },
      { place: 'Басейн', dist: '120 м' },
      { place: 'Разлог', dist: '4,5 км' },
      { place: 'Ски лифт Банско', dist: '9,5 км' },
    ],

    distances: [
      { place: 'Пиано бар', dist: '80 м' },
      { place: 'СПА зона (външна услуга)', dist: '100 м' },
      { place: 'Боулинг', dist: '110 м' },
      { place: 'Басейн', dist: '120 м' },
      { place: 'Ресторант', dist: '120 м' },
      { place: 'Кулинарен магазин', dist: '130 м' },
      { place: 'гр. Разлог', dist: '4,5 км' },
      { place: 'Фитнес', dist: '6 км' },
      { place: 'гр. Банско и ски лифт', dist: '9,5 км' },
    ],

    // Reviews (rendered only when SITE_CONFIG.reviews has verified entries)
    reviewsTitle: 'Отзиви от гости',

    // Host & Enquiry
    hostBannerTitle: `Вашият домакин — ${SITE_CONFIG.host.nameBg}`,
    hostBannerBio: `Отговарям лично на всяко запитване ${SITE_CONFIG.host.replyTimeBg} и с удоволствие ще ви помогна с информация за вилата, настаняването и района.`,
    hostLanguagesLabel: `Езици: ${SITE_CONFIG.host.languagesBg}`,
    hostCallBtn: 'Обади се',
    hostCardRole: `${SITE_CONFIG.host.nameBg}, домакин`,
    hostCardNote: 'Директна връзка по телефон или чрез формата. Без посредници.',

    formTitle: 'Запитване',
    formRequiredHint: '* задължително поле',
    formNameLabel: 'Име',
    formNamePlaceholder: 'Вашето име',
    formContactLabel: 'Телефон или имейл',
    formContactPlaceholder: 'напр. телефон или name@example.com',
    formContactHint: 'Достатъчен е един начин за връзка — телефон или имейл.',
    formMessageLabel: 'Съобщение (по желание)',
    formMessagePlaceholder: 'Напр. възраст на децата, желан час на пристигане или други въпроси...',
    formOptinLabel:
      'Искам да се абонирам, за да получавам съобщения за промоции, специални оферти и сезонни предложения',
    formOptinPrivacy: 'Политика за поверителност',
    formSubmitting: 'Изпращане...',

    // Validation & status
    errCheckinRequired: 'Моля, изберете дата на пристигане.',
    errCheckinPast: 'Датата на пристигане не може да е в миналото.',
    errCheckoutRequired: 'Моля, изберете дата на заминаване.',
    errCheckoutBefore: 'Заминаването трябва да е след пристигането',
    errNameRequired: 'Моля, въведете вашето име.',
    errContactRequired: 'Моля, въведете телефон или имейл.',
    errContactInvalid: 'Моля, въведете валиден телефонен номер или имейл адрес.',
    errSubmitFailed:
      'Получихме много заявки за кратко време. Изчакайте малко и опитайте отново, или натиснете «Покажи телефона», за да се обадите директно на Миряна.',
    errServerFailed:
      'Сървърът не успя да приеме запитването. Опитайте отново след минута, или натиснете «Покажи телефона», за да се обадите на Миряна.',
    errNetwork:
      'Няма връзка със сървъра. Проверете интернета и опитайте отново, или натиснете «Покажи телефона», за да се обадите на Миряна.',
    errRetryBtn: 'Опитайте отново',

    // Confirmation
    confirmHeading: 'Получихме запитването ви',
    confirmSuccessLead: 'Запитването е изпратено. Миряна ще ви отговори до 2 часа.',
    confirmBody: (range, nightsText, totalStr) =>
      `Запитването ви за ${range} (${nightsText}, ориентировъчно ${totalStr}) беше изпратено успешно. Ще потвърдим наличността и ще ви отговорим ${SITE_CONFIG.host.replyTimeBg}.`,
    confirmFallback: 'При спешен въпрос можете да се обадите директно:',
    confirmNewBtn: 'Изпрати ново запитване',

    // Email sign-up block near footer
    newsletterTitle: 'Специални оферти по имейл',
    newsletterDesc:
      'Абонирайте се, за да получавате съобщения за промоции, специални оферти и сезонни новини от Vista Villa.',
    newsletterEmailLabel: 'Имейл адрес',
    newsletterEmailPlaceholder: 'name@example.com',
    newsletterBtn: 'Абонирай се',
    newsletterNote:
      'Двойно потвърждение (double opt-in) и линк за отписване във всеки имейл. Без спам.',
    newsletterErrInvalid: 'Моля, въведете валиден имейл адрес.',
    newsletterSuccess: 'Благодарим ви! Записахме заявката ви за имейл бюлетина.',

    // Footer & Privacy modal
    footerPrivacy: 'Поверителност',
    privacyTitle: 'Поверителност и лични данни',
    privacyBody: [
      'Данните, които въвеждате във формата за запитване (име, телефон или имейл, дати и брой гости), се използват единствено за отговор на вашето запитване за престой във Vista Villa.',
      'Запитванията се записват сигурно на сървъра на сайта и се доставят директно до домакина по имейл или известие. Не споделяме вашите контакти с трети страни с рекламна цел.',
      'Абонаментът за съобщения за промоции и специални оферти е изцяло доброволен (неотметнат по подразбиране) и можете да се отпишете по всяко време с един клик.',
    ],
    modalClose: 'Затвори',
  },

  en: {
    metaTitle: 'Vista Villa — Mountain Villa near Razlog & Bansko',
    metaDescription:
      'Private mountain villa for up to 8 guests (4 adults + 4 children) in Katarino, near Razlog and Bansko. Fireplace, Pirin views, 100 Mbps Wi-Fi. Direct bookings from €300/night.',
    skipToContent: 'Skip to content',

    // Navigation
    navGallery: 'Photos',
    navVilla: 'The Villa',
    navAmenities: 'Amenities',
    navRooms: 'Rooms',
    navPrices: 'Rates',
    navLocation: 'Location',
    navContact: 'Contact',
    ctaCheckDates: 'Check dates',
    ctaCheckDatesMiryana: 'Check dates with Miryana',
    ctaCheckDatesShort: 'Check dates',
    locationTagline: 'KATARINO · PIRIN',
    heroBrandTitle: 'Vista Villa',
    bookingEyebrow: 'DIRECT BOOKING',
    futureRateNote: 'from 1 Feb 2027: €350',
    heroFromNight: '/ night · direct booking',
    heroPromoBadge: 'Promo until Jan 31',
    promoRemoveLabel: 'Remove promo code',
    promoVista10Pill: 'Code VISTA10 (−10%)',
    promoWeeklyPill: 'Weekly −15%',
    promoMonthlyPill: 'Monthly −30%',
    discountWeeklyLine: 'Weekly −15%',
    discountMonthlyLine: 'Monthly −30%',
    discountVista10Line: 'Code VISTA10 (−10%)',
    promoNonStackNotice15: 'A larger long-stay discount (−15%) is already applied',
    promoNonStackNotice30: 'A larger long-stay discount (−30%) is already applied',
    themeLightLabel: 'Light',
    themeDarkLabel: 'Dark',
    microReplyNote: 'Personal reply within 2 h · no booking fees',
    promoLabel: 'Promo code',
    promoApply: 'Apply',
    promoInvalid: 'Invalid promo code',
    promoApplied: 'Promo code (−{pct}%)',
    mosaicTitle: 'Feel the villa',
    mosaicBalcony: 'Balcony facing Pirin',
    mosaicBedroom: 'Cozy bedroom',
    mosaicKitchen: 'Kitchen',
    mosaicWinter: 'Winter Pirin',
    ratesTitle: 'Week or month?',
    rateWeekLabel: 'Week · 7 nights (−15%)',
    rateWeekFuture: 'from Feb 1: €2,082.50 · €255/night until Jan 31',
    rateMonthLabel: 'Month · 30 nights (−30%)',
    rateMonthFuture: 'from Feb 1: €7,350 · €210/night until Jan 31',
    hostSectionTitle: 'Host',
    houseRulesTitle: 'House rules',
    datePickPlaceholder: 'Select',
    datePickerPrevMonth: 'Previous month',
    datePickerNextMonth: 'Next month',
    phoneShowBtn: 'Show phone',
    hostCardSub: 'Personal replies · BG, EN',
    hostRuleNoPets: 'No pets',
    hostRuleNoSmoke: 'No smoking',
    hostRuleNoParty: 'No parties',
    tileBedrooms: '2 bedrooms',
    tileGuests: 'up to 8 guests',
    tileFireplace: 'Fireplace',
    tileFireplaceSub: 'in the living room',
    tilePoolDist: '100–120 m',
    tilePoolSub: 'to pools & SPA',
    tileBalcony: 'Balcony',
    tileBalconySub: 'Pirin view',
    tileEv: 'EV charger',
    tileEvSub: 'for electric cars',
    tileWifiSub: '100 Mbps',

    // Hero
    heroH1: 'Mountain villa\nwith Pirin views',
    heroValue: `Katarino, near Bansko · up to ${SITE_CONFIG.property.maxGuests} guests`,
    chipBedrooms: '2 bedrooms',
    chipArea: `${SITE_CONFIG.property.areaSqm} m²`,
    chipWifi: 'Wi-Fi 100 Mbps',

    // Booking card / calculator
    labelCheckin: 'Arrival',
    labelCheckout: 'Departure',
    labelGuests: 'Guests',
    labelAdults: 'Adults',
    labelChildren: 'Children',
    adultsHint: `Up to ${SITE_CONFIG.property.maxAdults} adults`,
    childrenHint: `Up to ${SITE_CONFIG.property.maxChildren} children`,
    guestDone: 'Done',
    priceFromLabel: 'from',
    perNightShort: '/ night',
    perNightWord: 'night',
    nightsSingular: 'night',
    nightsPlural: 'nights',
    nightsStaySingular: 'night',
    nightsStayPlural: 'nights',
    totalFor: 'Total for',
    stayTotalLabel: 'Stay total',
    bookingPromoNeedMinNights: 'Promo needs a minimum of {nights} nights',
    bookingLeadNote: 'Bookings at least {days} days before arrival',
    bookingPromoTitle: 'Holiday promo',
    bookingPromoLineLabel: 'Holiday promo',
    bookingPromoDescriptionStacks:
      '−{perNight}/night, book by {until}, minimum {minNights} nights, stacks with long-stay discounts and VISTA10.',
    bookingPromoDescriptionNoStacks:
      '−{perNight}/night, book by {until}, minimum {minNights} nights.',
    totalLabel: 'Total',
    selectDatesPrompt: 'Select dates to see total price',
    availabilityPromise: `We confirm availability ${SITE_CONFIG.host.replyTimeEn}`,
    directNoFeeNote: 'Direct request · Zero platform fees',
    rateSplitNote: 'Includes the rate update on 1 February 2027.',
    checkPriceTitle: 'Check price',
    sendRequestBtn: 'Send request',
    replyPromiseFooter: `We reply ${SITE_CONFIG.host.replyTimeEn}`,

    // Highlights
    hlView: 'Pirin Mountain view',
    hlFireplace: 'Fireplace',
    hlWifi: 'Wi-Fi 100 Mbps',
    hlGuests: `Up to ${SITE_CONFIG.property.maxGuests} guests`,

    // Gallery
    galleryTitle: 'Gallery',
    galleryAllBtn: 'All 15 photos',
    lightboxClose: 'Close gallery',
    lightboxPrev: 'Previous photo',
    lightboxNext: 'Next photo',

    // Villa & Facts
    villaTitle: 'The Villa',
    villaLead:
      'Private mountain villa for up to 8 guests with a fireplace, Pirin views and fast Wi-Fi — quietly situated in Katarino, between Razlog and Bansko.',
    villaP1:
      'Vista Villa combines natural timber and stone architecture with modern comfort — ideal for families, two couples with children, or month-long remote-work stays in the mountains.',
    villaP2:
      'Sleeping arrangement: 2 spacious bedrooms, each with one super king size bed and two pull-out children’s beds — up to 4 adults and 4 children in total.',
    factAreaLabel: 'Area',
    factAreaValue: `${SITE_CONFIG.property.areaSqm} m²`,
    factBedroomsLabel: 'Bedrooms',
    factBedroomsValue: '2 bedrooms',
    factGuestsLabel: 'Guests',
    factGuestsValue: '4 adults + 4 children',
    factAcLabel: 'Climate',
    factAcValue: '3 AC units',
    factLaundryLabel: 'Laundry',
    factLaundryValue: 'Washer + dryer',
    factWifiLabel: 'Internet',
    factWifiValue: '100 Mbps Wi-Fi',

    // Amenities
    amenitiesTitle: 'Amenities',
    amAc: 'Air conditioning',
    amWasher: 'Washer & dryer',
    amWifi: 'Wi-Fi',
    amFireplace: 'Fireplace',
    amKitchen: 'Full kitchen',
    amView: 'Mountain view',

    // Rooms
    roomsTitle: 'Rooms',
    roomsIntro:
      'Every room at a glance — spacious living area with kitchen, two bedrooms, modern bathroom and a panoramic Pirin balcony.',
    rooms: [
      {
        photoIndex: 5,
        img: 'img/thumbs/living-room-fireplace.webp',
        title: 'Living room',
        desc: 'Bright open-plan living room with custom timber furnishings, a stone fireplace and full-height Pirin views.',
        tags: ['Wood fireplace', 'Panoramic windows'],
      },
      {
        photoIndex: 2,
        img: 'img/thumbs/bedroom-1.webp',
        title: 'Bedroom 1',
        desc: 'Generous bedroom with a super king size bed, two pull-out children’s beds and a large wardrobe.',
        tags: ['Private balcony', 'Up to 2 adults + 2 children'],
      },
      {
        photoIndex: 4,
        img: 'img/thumbs/bedroom-2.webp',
        title: 'Bedroom 2',
        desc: 'Warm timber-ceiling bedroom with a super king size bed, two pull-out children’s beds and ample luggage space.',
        tags: ['Up to 2 adults + 2 children', 'Large wardrobe'],
      },
      {
        photoIndex: 6,
        img: 'img/thumbs/kitchen.webp',
        title: 'Kitchen',
        desc: 'Fully equipped kitchenette with induction hob, oven and a large solid-wood dining table for the whole group.',
        tags: ['Induction hob & oven', 'Large dining table'],
      },
      {
        photoIndex: 3,
        img: 'img/thumbs/bathroom.webp',
        title: 'Bathroom',
        desc: 'Smartly laid-out modern bathroom with a walk-in massage shower and a large heated illuminated mirror.',
        tags: ['Massage shower', 'Heated mirror'],
      },
      {
        photoIndex: 1,
        img: 'img/thumbs/balcony.webp',
        title: 'Balcony',
        desc: 'Spacious balcony with cushioned outdoor lounge seating overlooking the Pirin peaks and pine forest.',
        tags: ['Outdoor lounge seating', 'Pirin Mountain view'],
      },
    ],

    // Prices & Rules
    pricesTitle: 'Rates & house rules',
    pricesIntro:
      'Transparent direct rates for the entire villa (up to 8 guests) with zero booking-platform fees. Pick your dates to see the estimated total.',
    tierCurrentBadge: 'Until 31 January 2027',
    tierNextBadge: 'From 1 February 2027',
    tierNightlyLabel: 'Per night',
    tierWeeklyLabel: 'Weekly stay (7 nights)',
    tierMonthlyLabel: 'Monthly stay (30 nights)',
    tierChangeNotice:
      'From 1 February 2027 the rate updates to €350/night (€2,450 weekly, €10,500 monthly). Stays crossing 1 February are calculated accurately night by night.',
    calcTitle: 'Stay total calculator',
    calcSubtitle: 'No public availability calendar — select your requested dates and the host will confirm personally.',
    rulesTitle: 'House rules & practical details',
    rulesKnownTitle: 'Key rules',
    rulesKnown: [
      'Capacity: up to 8 guests (maximum 4 adults and 4 children across 2 bedrooms)',
      'No pets allowed',
      'No smoking indoors',
      'No parties or events',
      'EV charger available on site',
      'Fireplace, 3 AC units, washer & dryer, 100 Mbps Wi-Fi',
    ],
    rulesDetailsTitle: 'Confirmed upon enquiry',
    rulesDetails: [
      'Minimum stay, check-in and check-out times',
      'Security deposit, cancellation policy and cleaning fee',
      'Tourist tax, payment methods, invoicing and parking details',
    ],
    directTitle: 'Why book direct',
    directPoints: [
      {
        title: 'Talk directly to the host',
        text: 'Miryana personally answers your questions about the villa, your stay and the area.',
      },
      {
        title: 'Fast personal reply',
        text: `We confirm availability and exact stay details ${SITE_CONFIG.host.replyTimeEn}.`,
      },
      {
        title: 'Zero platform fees',
        text: 'Direct owner pricing with no third-party service markups.',
      },
    ],

    // Location
    locationTitle: 'Location',
    locationSubtitle: 'Address: Katarino complex, Razlog municipality (9.5 km from Bansko). Private independent villa situated on the complex grounds — not affiliated with the hotel.',
    openGoogleMaps: 'Open in Google Maps',
    openGoogleDirections: 'Directions',
    opensInNewTab: 'opens in new tab',
    mapEmbedTitle: 'Vista Villa on the map — Katarino',
    nearbyHeading: 'Nearby distances',
    locationChips: [
      { place: 'SPA area', dist: '100 m' },
      { place: 'Pool', dist: '120 m' },
      { place: 'Razlog', dist: '4.5 km' },
      { place: 'Bansko ski lift', dist: '9.5 km' },
    ],

    distances: [
      { place: 'Piano bar', dist: '80 m' },
      { place: 'SPA centre (external facility)', dist: '100 m' },
      { place: 'Bowling', dist: '110 m' },
      { place: 'Swimming pool', dist: '120 m' },
      { place: 'Restaurant', dist: '120 m' },
      { place: 'Gourmet shop', dist: '130 m' },
      { place: 'Razlog town', dist: '4.5 km' },
      { place: 'Fitness centre', dist: '6 km' },
      { place: 'Bansko & ski gondola', dist: '9.5 km' },
    ],

    // Reviews
    reviewsTitle: 'Guest reviews',

    // Host & Enquiry
    hostBannerTitle: `Your host — ${SITE_CONFIG.host.nameEn}`,
    hostBannerBio: `I reply personally to every enquiry ${SITE_CONFIG.host.replyTimeEn} and am happy to help with details about the villa, your stay and the area.`,
    hostLanguagesLabel: `Languages: ${SITE_CONFIG.host.languagesEn}`,
    hostCallBtn: 'Call',
    hostCardRole: `${SITE_CONFIG.host.nameEn}, host`,
    hostCardNote: 'Reach out directly by phone or enquiry form. No intermediaries.',

    formTitle: 'Enquiry',
    formRequiredHint: '* required field',
    formNameLabel: 'Name',
    formNamePlaceholder: 'Your name',
    formContactLabel: 'Phone or email',
    formContactPlaceholder: 'e.g. +359 896 840 077 or name@example.com',
    formContactHint: 'One contact method is all we need — phone or email.',
    formMessageLabel: 'Message (optional)',
    formMessagePlaceholder: 'E.g. children’s ages, expected arrival time or any questions...',
    formOptinLabel:
      'I want to subscribe to receive messages about promotions, special offers and seasonal updates',
    formOptinPrivacy: 'Privacy policy',
    formSubmitting: 'Sending...',

    // Validation & status
    errCheckinRequired: 'Please select an arrival date.',
    errCheckinPast: 'Arrival date cannot be in the past.',
    errCheckoutRequired: 'Please select a departure date.',
    errCheckoutBefore: 'Check-out must be after check-in',
    errNameRequired: 'Please enter your name.',
    errContactRequired: 'Please enter a phone number or email.',
    errContactInvalid: 'Please enter a valid phone number or email address.',
    errSubmitFailed:
      'We received too many requests in a short time. Please wait a moment and try again, or tap “Show phone” to call Miryana directly.',
    errServerFailed:
      'The server could not accept your enquiry. Try again in a minute, or tap “Show phone” to call Miryana.',
    errNetwork:
      'Could not reach the server. Check your internet and try again, or tap “Show phone” to call Miryana.',
    errRetryBtn: 'Try again',

    // Confirmation
    confirmHeading: 'We received your request',
    confirmSuccessLead: 'Your enquiry has been sent. Miryana will reply within 2 hours.',
    confirmBody: (range, nightsText, totalStr) =>
      `Your enquiry for ${range} (${nightsText}, estimated ${totalStr}) has been sent. We will confirm availability and reply ${SITE_CONFIG.host.replyTimeEn}.`,
    confirmFallback: 'Need a quick answer? Call directly:',
    confirmNewBtn: 'Send another request',

    // Newsletter
    newsletterTitle: 'Special offers by email',
    newsletterDesc:
      'Subscribe to receive messages about promotions, special offers and seasonal updates from Vista Villa.',
    newsletterEmailLabel: 'Email address',
    newsletterEmailPlaceholder: 'name@example.com',
    newsletterBtn: 'Subscribe',
    newsletterNote:
      'Double opt-in confirmation and an unsubscribe link in every email. No spam.',
    newsletterErrInvalid: 'Please enter a valid email address.',
    newsletterSuccess: 'Thank you! Your newsletter sign-up request has been recorded.',

    // Footer & Privacy modal
    footerPrivacy: 'Privacy',
    privacyTitle: 'Privacy & personal data',
    privacyBody: [
      'Details submitted through the enquiry form (name, phone or email, requested dates and guests) are used solely to reply to your stay request at Vista Villa.',
      'Enquiries are recorded securely on this site\'s server and delivered directly to the host by email or notification. We never sell or share your contact details with third parties for advertising.',
      'The promotions and special-offers email sign-up is strictly optional (unticked by default), with a one-click unsubscribe link in every message.',
    ],
    modalClose: 'Close',
  },
};

export function formatGuestsSummary(adults, children, lang = 'bg') {
  if (lang === 'bg') {
    const aWord = adults === 1 ? 'възрастен' : 'възрастни';
    const cWord = children === 1 ? 'дете' : 'деца';
    return `${adults} ${aWord}, ${children} ${cWord}`;
  }
  const aWord = adults === 1 ? 'adult' : 'adults';
  const cWord = children === 1 ? 'child' : 'children';
  return `${adults} ${aWord}, ${children} ${cWord}`;
}

export function formatNightsLabel(nights, lang = 'bg') {
  const t = TRANSLATIONS[lang];
  return `${nights} ${nights === 1 ? t.nightsSingular : t.nightsPlural}`;
}

export function formatStayNightsLabel(nights, lang = 'bg') {
  const t = TRANSLATIONS[lang];
  return `${nights} ${nights === 1 ? t.nightsStaySingular : t.nightsStayPlural}`;
}

/** @param {string} untilIso YYYY-MM-DD */
export function formatPromoUntilShort(untilIso, lang = 'bg') {
  const dt = parseIsoDate(untilIso);
  if (!dt) return '';
  if (lang === 'en') {
    return new Intl.DateTimeFormat('en-GB', {
      day: 'numeric',
      month: 'short',
      timeZone: 'UTC',
    }).format(dt);
  }
  const d = dt.getUTCDate();
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  return `${d}.${m}`;
}

/** @param {string} untilIso YYYY-MM-DD */
export function formatPromoUntilBanner(untilIso, lang = 'bg') {
  const dt = parseIsoDate(untilIso);
  if (!dt) return '';
  if (lang === 'en') {
    return new Intl.DateTimeFormat('en-GB', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      timeZone: 'UTC',
    }).format(dt);
  }
  const d = dt.getUTCDate();
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const y = dt.getUTCFullYear();
  return `${d}.${m}.${y}`;
}

function formatPromoPerNightAmount(perNight, lang = 'bg') {
  if (lang === 'en') return formatEur(perNight, 'en');
  const whole = Number.isInteger(perNight) ? String(perNight) : String(perNight).replace('.', ',');
  return `€${whole}`;
}

/** @returns {{ left: string, right: string }} */
export function formatBookingPromoLineParts(discountEur, lang = 'bg') {
  const dict = TRANSLATIONS[lang] || TRANSLATIONS.bg;
  return {
    left: dict.bookingPromoLineLabel,
    right: `−${formatEur(discountEur, lang)}`,
  };
}

export function formatBookingPromoTitle(lang = 'bg') {
  const dict = TRANSLATIONS[lang] || TRANSLATIONS.bg;
  return dict.bookingPromoTitle;
}

export function formatBookingPromoDescription(
  perNight,
  untilIso,
  minNights,
  stacksWithCode,
  lang = 'bg'
) {
  const dict = TRANSLATIONS[lang] || TRANSLATIONS.bg;
  if (!(perNight > 0) || !untilIso) return '';
  const until = formatPromoUntilBanner(untilIso, lang);
  const perNightStr = formatPromoPerNightAmount(perNight, lang);
  const template =
    stacksWithCode === false
      ? dict.bookingPromoDescriptionNoStacks
      : dict.bookingPromoDescriptionStacks;
  return template
    .replace(/\{perNight\}/g, perNightStr)
    .replace(/\{until\}/g, until)
    .replace(/\{minNights\}/g, String(minNights));
}

export function formatBookingLeadNote(days, lang = 'bg') {
  const dict = TRANSLATIONS[lang] || TRANSLATIONS.bg;
  return (dict.bookingLeadNote || '').replace(/\{days\}/g, String(days));
}
