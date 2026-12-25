import { SITE_CONFIG } from './config.js';
import { formatEur, parseIsoDate } from './pricing.js';

export const GALLERY_PHOTOS = [
  {
    id: 'living-room',
    full: '/img/living-room.webp',
    thumb: '/img/thumbs/living-room.webp',
    roomBg: 'Дневна',
    roomEn: 'Living room',
    captionBg: 'Дневна с дървен таван, сив ъглов диван, телевизор и отворена кухня',
    captionEn: 'Living room with timber ceiling, grey corner sofa, TV and open kitchen',
  },
  {
    id: 'balcony',
    full: '/img/balcony-enhanced.jpg',
    thumb: '/img/thumbs/balcony.webp',
    roomBg: 'Балкон',
    roomEn: 'Balcony',
    captionBg: 'Балкон с два фотьойла, масичка и гледка към борове и планина',
    captionEn: 'Balcony with two armchairs, a small table and a view of pines and mountains',
  },
  {
    id: 'bedroom-1',
    full: '/img/bedroom-1.webp',
    thumb: '/img/thumbs/bedroom-1.webp',
    roomBg: 'Спалня 1',
    roomEn: 'Bedroom 1',
    captionBg: 'Спалня с двойно легло, сива кувертюра, дървен таван и врата към балкон',
    captionEn: 'Bedroom with a double bed, grey cover, timber ceiling and a balcony door',
  },
  {
    id: 'bathroom',
    full: '/img/bathroom.webp',
    thumb: '/img/thumbs/bathroom.webp',
    roomBg: 'Баня',
    roomEn: 'Bathroom',
    captionBg: 'Баня с мивка, тоалетна и стъклена душкабина с душ тип дъжд',
    captionEn: 'Bathroom with sink, toilet and glass shower with a large rain head',
  },
  {
    id: 'bedroom-2',
    full: '/img/bedroom-2-enhanced.jpg',
    thumb: '/img/thumbs/bedroom-2.webp',
    roomBg: 'Спалня 2',
    roomEn: 'Bedroom 2',
    captionBg: 'Спалня с двойно легло, шарена кувертюра, стол и прозорци към дървета',
    captionEn: 'Bedroom with a double bed, patterned cover, a chair and windows onto trees',
  },
  {
    id: 'living-room-fireplace',
    full: '/img/living-room-fireplace-enhanced.jpg',
    thumb: '/img/thumbs/living-room-fireplace.webp',
    roomBg: 'Дневна и камина',
    roomEn: 'Living room & fireplace',
    captionBg: 'Дневна с каменна камина, сив ъглов диван и високи прозорци към планината',
    captionEn: 'Living room with a stone fireplace, grey corner sofa and tall windows facing the mountains',
  },
  {
    id: 'kitchen',
    full: '/img/kitchen-enhanced.jpg',
    thumb: '/img/thumbs/kitchen.webp',
    roomBg: 'Кухня и трапезария',
    roomEn: 'Kitchen & dining',
    captionBg: 'Кухня с тъмни шкафове, дървена маса и гледка към дневната с камина',
    captionEn: 'Kitchen with dark cabinets, a wooden table and a view of the living-room fireplace',
  },
  {
    id: 'hero',
    full: '/img/villa-facade.webp',
    thumb: '/img/thumbs/villa-facade.webp',
    roomBg: 'Екстериор',
    roomEn: 'Exterior',
    captionBg: 'Дървена двуетажна фасада с външна стълба, балкон и нацепени дърва',
    captionEn: 'Two-storey timber facade with outdoor stairs, balcony and stacked firewood',
  },
  {
    id: 'bedroom-1-alt',
    full: '/img/bedroom-1-alt.webp',
    thumb: '/img/thumbs/bedroom-1-alt.webp',
    roomBg: 'Спалня 1',
    roomEn: 'Bedroom 1',
    captionBg: 'Спалня с двойно легло, гледана откъм краката на леглото, с прозорец и тъмни завеси',
    captionEn: 'Double bedroom seen from the foot of the bed, with a window and dark curtains',
  },
  {
    id: 'bedroom-2-alt',
    full: '/img/bedroom-2-alt.webp',
    thumb: '/img/thumbs/bedroom-2-alt.webp',
    roomBg: 'Спалня 2',
    roomEn: 'Bedroom 2',
    captionBg: 'Спалня с двойно легло, стол с плюшена играчка и два прозореца',
    captionEn: 'Bedroom with a double bed, a chair with a stuffed toy and two windows',
  },
  {
    id: 'pirin-winter-sun',
    full: '/img/pirin-winter-sun.webp',
    thumb: '/img/thumbs/pirin-winter-sun.webp',
    roomBg: 'Гледка зиме',
    roomEn: 'Winter view',
    captionBg: 'Заснежени дървета и покриви пред планинска верига под синьо небе',
    captionEn: 'Snowy trees and roofs in front of a mountain range under a blue sky',
  },
  {
    id: 'pirin-winter-morning',
    full: '/img/pirin-winter-morning-enhanced.jpg',
    thumb: '/img/thumbs/pirin-winter-morning.webp',
    roomBg: 'Утрин в Пирин',
    roomEn: 'Morning over Pirin',
    captionBg: 'Заснежени покриви, борове и планински върхове в утринна светлина',
    captionEn: 'Snow-covered roofs, pines and mountain peaks in morning light',
  },
  {
    id: 'pirin-snow',
    full: '/img/pirin-snow.webp',
    thumb: '/img/thumbs/pirin-snow.webp',
    roomBg: 'Зимна гледка',
    roomEn: 'Winter view',
    captionBg: 'Сняг в двора, заснежени дървета и мъгливи планини',
    captionEn: 'Snow in the yard, snow-laden trees and misty mountains',
  },
  {
    id: 'villa-autumn',
    full: '/img/villa-autumn.webp',
    thumb: '/img/thumbs/villa-autumn.webp',
    roomBg: 'Вилата през есента',
    roomEn: 'Villa in autumn',
    captionBg: 'Къща с каменна стена и големи прозорци сред есенни дървета и морава',
    captionEn: 'House with a stone wall and large windows among autumn trees and lawn',
  },
  {
    id: 'pirin-autumn',
    full: '/img/pirin-autumn.webp',
    thumb: '/img/thumbs/pirin-autumn.webp',
    roomBg: 'Есенна панорама',
    roomEn: 'Autumn panorama',
    captionBg: 'Есенни дървета, зелена морава и планина под синьо небе с леки облаци',
    captionEn: 'Autumn trees, green lawn and mountains under a blue sky with light clouds',
  },
];

export const HOUSE_RULES_LIST = {
  bg: [
    'Минимален престой: 2 нощувки',
    'Настаняване след 14:00, напускане до 11:00',
    'Безплатно частно паркиране',
    'Туристическият данък е включен в цената',
    'При месечен престой са включени ток, вода, дърва и почистване',
    'Часовете на трансфера до гондолата се уточняват в ски магазина на хотела',
  ],
  en: [
    'Minimum stay: 2 nights',
    'Check-in after 14:00, check-out by 11:00',
    'Free private parking',
    'Tourist tax is included in the price',
    'Monthly stays include electricity, water, firewood and cleaning',
    'Gondola shuttle times vary; guests check with the hotel ski shop',
  ],
};

export const TRANSLATIONS = {
  bg: {
    metaTitle: 'Vista Villa: дом с камина под наем в Катарино, до Банско',
    metaDescription:
      'Етаж от къща със самостоятелен вход под наем в Катарино, до Разлог и Банско, за до 8 гости (4 възрастни и 4 деца). Камина, гледка към Пирин и директна резервация от домакина.',
    skipToContent: 'Към съдържанието',

    navMainAria: 'Основна навигация',
    navMobileAria: 'Мобилна навигация',
    langSwitchAria: 'Избор на език',
    langSwitchToEn: 'Switch to English',
    langSwitchToBg: 'Превключи на български',
    themeToggleAria: 'Светла / тъмна тема',
    themeToggleTitle: 'Светла / тъмна тема',
    mobileBarAria: 'Бърза резервация',
    bookingCardAria: 'Директна резервация',
    lightboxOpenGalleryAria: 'Отвори галерията',

    // Navigation
    navGallery: 'Снимки',
    navVilla: 'За дома',
    navAmenities: 'Удобства',
    navRooms: 'Стаи',
    navPrices: 'Цени',
    navLocation: 'Локация',
    navContact: 'Контакт',
    ctaSelectDates: 'Изберете дати',
    ctaSendEnquiryDates: 'Изпратете запитване',
    ctaMobileEnquire: 'Изпратете запитване',
    ctaCheckDates: 'Изберете дати',
    ctaCheckDatesMiryana: 'Изберете дати',
    ctaCheckDatesShort: 'Запитване',
    locationTagline: 'КАТАРИНО · ПИРИН',
    heroLocation: 'Катарино · Пирин',
    heroBrandTitle: 'Vista Villa',
    bookingEyebrow: 'ДИРЕКТНО ЗАПИТВАНЕ',
    futureRateNote:
      'От 1 февруари 2027: €350/нощ (7 нощувки €2\u00A0082,50, 30 нощувки €7\u00A0350)',
    heroFromNight: '/ нощ · директно от собственика',
    heroPromoBadge: '−€50/нощ · резервирайте до 31.01',
    heroH1Promise: 'Планински дом с гледка към Пирин',
    heroCtaSelectDates: 'Изберете дати',
    heroImageAlt: 'Дневна с каменна камина, сив ъглов диван и високи прозорци към планината',
    promoRemoveLabel: 'Премахни промо кода',
    promoCodePill: 'Промо код (−10%)',
    promoWeeklyPill: 'Седмична −15%',
    promoMonthlyPill: 'Месечна −30%',
    discountWeeklyLine: 'Седмична −15%',
    discountMonthlyLine: 'Месечна −30%',
    discountCodeLine: 'Промо код (−10%)',
    promoNonStackNotice15: 'Вече е приложена по-голяма отстъпка (−15%)',
    promoNonStackNotice30: 'Вече е приложена по-голяма отстъпка (−30%)',
    themeLightLabel: 'Светла',
    themeDarkLabel: 'Тъмна',
    microReplyNote: 'Миряна отговаря лично до 2 ч · без такси',
    promoLabel: 'Имате код?',
    promoApply: 'Приложи',
    promoInvalid: 'Невалиден промо код',
    promoApplied: 'Промо код (−{pct}%)',
    viewTitle: 'Гледката към Пирин',
    viewAfterSnow: 'След снега',
    viewWinterMorning: 'Зимна сутрин',
    viewAutumn: 'Есен',
    viewAfterSnowAlt: 'Заснежени дървета и покриви пред планинска верига под синьо небе',
    viewWinterMorningAlt: 'Заснежени покриви, борове и планински върхове в утринна светлина',
    viewAutumnAlt: 'Есенни дървета, зелена морава и планина под синьо небе с леки облаци',
    photoBalconyAlt: 'Балкон с два фотьойла, масичка и гледка към борове и планина',
    photoBedroomAlt: 'Спалня с двойно легло, гледана откъм краката на леглото, с прозорец и тъмни завеси',
    photoFireplaceAlt: 'Дневна с каменна камина, сив ъглов диван и високи прозорци към планината',
    photoKitchenAlt: 'Кухня с тъмни шкафове, дървена маса и гледка към дневната с камина',
    photoBathroomAlt: 'Баня с мивка, тоалетна и стъклена душкабина с душ тип дъжд',
    ratesTitle: 'Престой за седмица или месец',
    rateWeekLabel: 'Седмица · 7 нощи (−15%)',
    rateWeekFuture: '€255/нощ до 31.01 · от 01.02: €2\u00A0082,50',
    rateMonthLabel: 'Месец · 30 нощи (−30%)',
    rateMonthFuture: '€210/нощ до 31.01 · от 01.02: €7\u00A0350',
    hostSectionTitle: 'Вашият домакин',
    houseRulesTitle: 'Правила',
    houseRulesList: HOUSE_RULES_LIST.bg,
    datePickPlaceholder: 'Изберете',
    datePickerPrevMonth: 'Предишен месец',
    datePickerNextMonth: 'Следващ месец',
    datePickerLegendUnavailable: 'Недостъпна дата',
    datePickerLegendPast: 'Минала дата или твърде скоро',
    datePickerDayUnavailable: 'недостъпна',
    datePickerLoading: 'Зареждане…',
    datePickerLoadError: 'Календарът за наличност не се зареди.',
    datePickerRetry: 'Опитай отново',
    datePickerDayBooked: 'недостъпна',
    datePickerDayPast: 'минала или твърде скоро',
    datePickerDaySelectedArrival: 'избрано пристигане',
    datePickerDayMinStay: 'минимум 2 нощувки',
    datePickerDayOutOfReach: 'извън обхват за отпътуване',
    phoneShowBtn: 'Обади се на Миряна',
    phoneShowBtnHeader: 'Обади се',
    hostCardSub: `${SITE_CONFIG.host.nameBg} · отговаря лично · BG, EN`,
    hostRuleNoPets: 'Без любимци',
    hostRuleNoSmoke: 'Без пушене',
    hostRuleNoParty: 'Без партита',
    tileBedrooms: '2 спални',
    tileGuests: 'до 8 гости',
    tileFireplace: 'Камина',
    tileFireplaceSub: 'в дневната',
    tilePoolDist: '100–120 м пеша',
    tilePoolSub: 'до басейни и СПА',
    tileBalcony: 'Балкон',
    tileBalconySub: 'с гледка към Пирин',
    tileKitchen: 'Кухня',
    tileKitchenSub: 'с трапезна маса',
    tileBathroom: 'Баня',
    tileBathroomSub: 'с душ',
    tileShuttle: 'Безплатен трансфер',
    tileShuttleSub: 'до гондолата в Банско',
    tileEv: 'Безплатен трансфер',
    tileEvSub: 'до гондолата в Банско',
    tileAc: '3 климатика',
    tileAcSub: 'на целия етаж',
    tileWifiSub: '100 Mbps',

    // Hero
    heroValue: `Катарино · етаж от къща · до ${SITE_CONFIG.property.maxGuests} гости`,
    chipBedrooms: '2 спални',
    chipArea: `${SITE_CONFIG.property.areaSqm} кв.м`,
    chipWifi: 'Wi-Fi 100 Mbps',

    // Booking card / calculator
    labelCheckin: 'Пристигане',
    labelCheckout: 'Заминаване',
    labelGuests: 'Гости',
    labelAdults: 'Възрастни',
    labelChildren: 'Деца',
    guestFewerAdults: 'Един възрастен по-малко',
    guestMoreAdults: 'Още един възрастен',
    guestFewerChildren: 'Едно дете по-малко',
    guestMoreChildren: 'Още едно дете',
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
    bookingPromoNeedMinNights:
      'Празничната промоция изисква минимум {nights} нощувки · резервирайте до 31.01',
    bookingLeadNote: 'Резервации поне {days} дни преди пристигане',
    bookingMinStayNote: 'Минимум {nights} нощувки',
    bookingStayRules: 'Минимум {min} нощувки · −{weekPct}% от {weekNights} · −{monthPct}% от {monthNights}',
    bookingPromoTag: '−{amount}/нощ при резервация до {until}',
    bookingPromoWith: 'С промоцията: {promo} до {until}, {next} от {from}',
    heroPromoBadgePhone: 'Промоция −{amount}/нощ',
    bookingPromoTitle: 'Празнична промоция',
    bookingPromoLineLabel: 'Празнична промоция (−€50 на нощ)',
    formPromoSummaryChip: 'Промо: резервирайте до 31.01',
    bookingPromoDescriptionStacks:
      '−{perNight}/нощ, резервирайте до {until}, минимум {minNights} нощувки. Комбинира се със седмични и месечни отстъпки.',
    bookingPromoDescriptionNoStacks:
      '−{perNight}/нощ, резервирайте до {until}, минимум {minNights} нощувки.',
    totalLabel: 'Общо',
    selectDatesPrompt: 'Изберете дати, за да видите общата сума',
    noDatesLink: 'Нямате дати още? Задайте въпрос',
    formDatesNotSure: 'Дати: още не знам',
    promoCodePlaceholder: 'Промо код',
    availabilityPromise: `${SITE_CONFIG.host.nameBg} потвърждава наличността ${SITE_CONFIG.host.replyTimeBg}`,
    directNoFeeNote: 'Директно запитване · Без такси на платформи',
    rateSplitNote: 'Включва промяната на тарифата от 1 февруари 2027 г.',
    checkPriceTitle: 'Сумата за престоя',
    sendRequestBtn: 'Изпрати запитване',
    replyPromiseFooter: `${SITE_CONFIG.host.nameBg} ще ви отговори ${SITE_CONFIG.host.replyTimeBg}`,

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
    villaTitle: 'За дома',
    villaLead:
      'Етаж от къща със самостоятелен вход за до 8 души с камина, панорама към Пирин и бърз интернет — разположен на тихо място в местност Катарино, между Разлог и Банско.',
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

    // Amenities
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
        img: '/img/thumbs/living-room-fireplace.webp',
        title: 'Дневна',
        desc: 'Светло пространство с дизайнерски мебели от дърво, каменна камина и високи прозорци към Пирин.',
        tags: ['Камина на дърва', 'Панорамна гледка'],
      },
      {
        photoIndex: 2,
        img: '/img/thumbs/bedroom-1.webp',
        title: 'Спалня 1',
        desc: 'Просторна спалня със super king size легло, две детски разтегателни легла и голям гардероб.',
        tags: ['Самостоятелен балкон', 'До 2 възрастни + 2 деца'],
      },
      {
        photoIndex: 4,
        img: '/img/thumbs/bedroom-2.webp',
        title: 'Спалня 2',
        desc: 'Уютна спалня със super king size легло, две детски разтегателни легла и просторен гардероб.',
        tags: ['До 2 възрастни + 2 деца', 'Голям гардероб'],
      },
      {
        photoIndex: 6,
        img: '/img/thumbs/kitchen.webp',
        title: 'Кухня',
        desc: 'Напълно оборудван кухненски бокс с индукционни котлони, фурна и голяма дървена маса за хранене.',
        tags: ['Индукционни котлони и фурна', 'Голяма трапезна маса'],
      },
      {
        photoIndex: 3,
        img: '/img/thumbs/bathroom.webp',
        title: 'Баня',
        desc: 'Модерна баня с добре усвоено пространство, душ кабина с масажен душ и голямо огледало с осветление и отопление.',
        tags: ['Масажен душ', 'Огледало с отопление'],
      },
      {
        photoIndex: 1,
        img: '/img/thumbs/balcony.webp',
        title: 'Балкон',
        desc: 'Големият балкон е отлично място за сутрешно кафе с мека външна мебел и панорамна гледка към Пирин.',
        tags: ['Мека външна мебел', 'Гледка към Пирин'],
      },
    ],

    // Prices & Rules
    pricesTitle: 'Цени и условия',
    pricesIntro:
      'Ясни цени за целия етаж (до 8 гости), без скрити комисиони от платформи. Изберете дати, за да видите общата сума.',
    tierCurrentBadge: 'До 31 януари 2027 г.',
    tierNextBadge: 'От 1 февруари 2027 г.',
    tierNightlyLabel: 'Нощувка',
    tierWeeklyLabel: 'Седмичен престой (7 нощи)',
    tierMonthlyLabel: 'Месечен престой (30 нощи)',
    tierChangeNotice:
      'От 1 февруари 2027 г. нощувката става €350 (7 нощувки €2\u00A0082,50, 30 нощувки €7\u00A0350). При престой, който обхваща и двата периода, калкулаторът изчислява всяка нощ по точната ѝ тарифа.',
    calcTitle: 'Калкулатор за престоя',
    calcSubtitle:
      'Календарът показва дни, в които не можете да се настаните — изберете свободни дати; домакинът потвърждава лично.',
    rulesTitle: 'Правила и удобства на престоя',
    directTitle: 'Защо да резервирате директно',
    directPoints: [
      {
        title: 'Говорите с Миряна лично',
        text: 'Собственикът отговаря на въпроси за вилата, настаняването и района — без посредник.',
      },
      {
        title: 'Отговор до 2 часа',
        text: `Потвърждаваме наличността и сумата за престоя ${SITE_CONFIG.host.replyTimeBg}.`,
      },
      {
        title: 'Без такси на платформи',
        text: 'Директна цена на собственика — без комисионни и надценки от сайтове за резервации.',
      },
    ],

    // Location
    locationTitle: 'Локация',
    locationSubtitle:
      'Vista Villa (Вила Виста) е етаж от къща със самостоятелен вход в Катарино, до Разлог и Банско. Комплекс Катарино, общ. Разлог — на около 12 км от гондолата в Банско.',
    locationComplexNote:
      'В комплекса (платено, при хотела): термални басейни и зареждане за електромобили. Наличността не е гарантирана.',
    eventsHomeLink: 'Събития край Банско и Разлог',
    footerGuidesHeading: 'Полезно',
    footerLinkSki: 'Ски в Банско от Катарино',
    footerLinkGettingHere: 'Как да стигнете от София',
    footerLinkStays: 'Престой за седмица или месец',
    openGoogleMaps: 'Отвори в Google Maps',
    openGoogleDirections: 'Упътване',
    opensInNewTab: 'отваря се в нов раздел',
    mapEmbedTitle: 'Vista Villa на картата — Катарино',
    nearbyHeading: 'В близост до вилата',
    locationChips: [
      { place: 'СПА зона', dist: '100 м' },
      { place: 'Басейн', dist: '120 м' },
      { place: 'Разлог', dist: '4,5 км' },
      { place: 'Трансфер до гондолата', dist: 'около 12 км' },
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
      { place: 'гр. Банско и гондола', dist: 'около 12 км' },
    ],

    // Reviews (rendered only when SITE_CONFIG.reviews has verified entries)
    reviewsTitle: 'Отзиви от гости',

    // Host & Enquiry
    hostBannerTitle: `Вашият домакин — ${SITE_CONFIG.host.nameBg}`,
    hostBannerBio: `Отговарям лично на всяко запитване ${SITE_CONFIG.host.replyTimeBg} и с удоволствие ще ви помогна с информация за вилата, настаняването и района.`,
    hostLanguagesLabel: `Езици: ${SITE_CONFIG.host.languagesBg}`,
    hostCallBtn: 'Обади се',
    hostCardRole: `${SITE_CONFIG.host.nameBg}, вашият домакин`,
    hostBio:
      'Здравейте, аз съм Миряна! Пишете ми или се обадете директно — без посредници и без такси. Отговарям лично, до 2 часа, на български и английски. С удоволствие ще ви дам съвети за района на Банско и Разлог и ще ви помогна да планирате престоя си. — Миряна',
    hostImageAlt: `Портрет на ${SITE_CONFIG.host.nameBg}, домакин на Vista Villa`,
    hostCardNote: 'Телефон или форма — директно с домакина, без посредници и комисиони.',

    formTitle: 'Запитване',
    formTitleWithDates: 'Запитване за дати',
    formRequiredHint: '* задължително поле',
    formNameLabel: 'Име',
    formNamePlaceholder: 'Вашето име',
    formContactLabel: 'Телефон или имейл',
    formContactPlaceholder: 'Тел. или имейл',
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
    errMinStay: 'Минималният престой е 2 нощувки.',
    errNameRequired: 'Моля, въведете вашето име.',
    errContactRequired: 'Моля, въведете телефон или имейл.',
    errContactInvalid: 'Моля, въведете валиден телефонен номер или имейл адрес.',
    errSubmitFailed:
      'Получихме много заявки за кратко време. Изчакайте малко и опитайте отново, или натиснете «Обади се на Миряна», за да се обадите директно.',
    errServerFailed:
      'Сървърът не успя да приеме запитването. Опитайте отново след минута, или натиснете «Обади се на Миряна», за да се обадите.',
    errNetwork:
      'Няма връзка със сървъра. Проверете интернета и опитайте отново, или натиснете «Обади се на Миряна», за да се обадите.',
    errRetryBtn: 'Опитайте отново',

    // Confirmation
    confirmHeading: 'Получихме запитването ви',
    confirmSuccessLead: `Запитването е изпратено. ${SITE_CONFIG.host.nameBg} ще ви отговори до 2 часа.`,
    confirmBody: (range, nightsText, totalStr) =>
      `Запитването ви за ${range} (${nightsText}, ориентировъчно ${totalStr}) е изпратено. ${SITE_CONFIG.host.nameBg} ще потвърди наличността и ще ви отговори ${SITE_CONFIG.host.replyTimeBg}.`,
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
      'Броим посещенията на сайта само като общи дневни числа. Броячът не използва бисквитки и не записва IP адреси. При техническа грешка сървърът може да запише вашия IP адрес в дневника си за грешки.',
    ],
    modalClose: 'Затвори',
  },

  en: {
    metaTitle: 'Vista Villa: 2-bedroom mountain home in Katarino, near Bansko',
    metaDescription:
      'Floor of a house with its own entrance to rent in Katarino, near Razlog and Bansko, for up to 8 guests (4 adults and 4 children). Fireplace, Pirin views and direct booking with the host.',
    skipToContent: 'Skip to content',

    navMainAria: 'Main navigation',
    navMobileAria: 'Mobile navigation',
    langSwitchAria: 'Language',
    langSwitchToEn: 'Switch to English',
    langSwitchToBg: 'Превключи на български',
    themeToggleAria: 'Light / dark theme',
    themeToggleTitle: 'Light / dark theme',
    mobileBarAria: 'Quick booking',
    bookingCardAria: 'Direct booking',
    lightboxOpenGalleryAria: 'Open gallery',

    // Navigation
    navGallery: 'Photos',
    navVilla: 'The home',
    navAmenities: 'Amenities',
    navRooms: 'Rooms',
    navPrices: 'Rates',
    navLocation: 'Location',
    navContact: 'Contact',
    ctaSelectDates: 'Select dates',
    ctaSendEnquiryDates: 'Send enquiry',
    ctaMobileEnquire: 'Send enquiry',
    ctaCheckDates: 'Select dates',
    ctaCheckDatesMiryana: 'Select dates',
    ctaCheckDatesShort: 'Enquire',
    locationTagline: 'KATARINO · PIRIN',
    heroLocation: 'Katarino · Pirin',
    heroBrandTitle: 'Vista Villa',
    bookingEyebrow: 'DIRECT ENQUIRY',
    futureRateNote:
      'From 1 February 2027: €350/night (7 nights €2,082.50, 30 nights €7,350)',
    heroFromNight: '/ night · direct from the owner',
    heroPromoBadge: '−€50/night · book by 31.01',
    heroH1Promise: 'Mountain home with Pirin views',
    heroCtaSelectDates: 'Select dates',
    heroImageAlt: 'Living room with a stone fireplace, grey corner sofa and tall windows facing the mountains',
    promoRemoveLabel: 'Remove promo code',
    promoCodePill: 'Promo code (−10%)',
    promoWeeklyPill: 'Weekly −15%',
    promoMonthlyPill: 'Monthly −30%',
    discountWeeklyLine: 'Weekly −15%',
    discountMonthlyLine: 'Monthly −30%',
    discountCodeLine: 'Promo code (−10%)',
    promoNonStackNotice15: 'A larger long-stay discount (−15%) is already applied',
    promoNonStackNotice30: 'A larger long-stay discount (−30%) is already applied',
    themeLightLabel: 'Light',
    themeDarkLabel: 'Dark',
    microReplyNote: 'Miriana replies personally within 2 h · no booking fees',
    promoLabel: 'Have a code?',
    promoApply: 'Apply',
    promoInvalid: 'Invalid promo code',
    promoApplied: 'Promo code (−{pct}%)',
    viewTitle: 'The view of Pirin',
    viewAfterSnow: 'After the snow',
    viewWinterMorning: 'Winter morning',
    viewAutumn: 'Autumn',
    viewAfterSnowAlt: 'Snowy trees and roofs in front of a mountain range under a blue sky',
    viewWinterMorningAlt: 'Snow-covered roofs, pines and mountain peaks in morning light',
    viewAutumnAlt: 'Autumn trees, green lawn and mountains under a blue sky with light clouds',
    photoBalconyAlt: 'Balcony with two armchairs, a small table and a view of pines and mountains',
    photoBedroomAlt: 'Double bedroom seen from the foot of the bed, with a window and dark curtains',
    photoFireplaceAlt: 'Living room with a stone fireplace, grey corner sofa and tall windows facing the mountains',
    photoKitchenAlt: 'Kitchen with dark cabinets, a wooden table and a view of the living-room fireplace',
    photoBathroomAlt: 'Bathroom with sink, toilet and glass shower with a large rain head',
    ratesTitle: 'Stay for a week or a month',
    rateWeekLabel: 'Week · 7 nights (−15%)',
    rateWeekFuture: '€255/night until Jan 31 · from Feb 1: €2,082.50',
    rateMonthLabel: 'Month · 30 nights (−30%)',
    rateMonthFuture: '€210/night until Jan 31 · from Feb 1: €7,350',
    hostSectionTitle: 'Your host',
    houseRulesTitle: 'House rules',
    houseRulesList: HOUSE_RULES_LIST.en,
    datePickPlaceholder: 'Select',
    datePickerPrevMonth: 'Previous month',
    datePickerNextMonth: 'Next month',
    datePickerLegendUnavailable: 'Unavailable',
    datePickerLegendPast: 'Past or too soon to book',
    datePickerDayUnavailable: 'unavailable',
    datePickerLoading: 'Loading…',
    datePickerLoadError: 'The availability calendar did not load.',
    datePickerRetry: 'Try again',
    datePickerDayBooked: 'unavailable',
    datePickerDayPast: 'past or too soon',
    datePickerDaySelectedArrival: 'selected arrival',
    datePickerDayMinStay: '2-night minimum',
    datePickerDayOutOfReach: 'checkout out of reach',
    phoneShowBtn: 'Call Miriana',
    phoneShowBtnHeader: 'Call',
    hostCardSub: `${SITE_CONFIG.host.nameEn} · personal replies · BG, EN`,
    hostRuleNoPets: 'No pets',
    hostRuleNoSmoke: 'No smoking',
    hostRuleNoParty: 'No parties',
    tileBedrooms: '2 bedrooms',
    tileGuests: 'up to 8 guests',
    tileFireplace: 'Fireplace',
    tileFireplaceSub: 'in the living room',
    tilePoolDist: '100–120 m walk',
    tilePoolSub: 'to pools & SPA',
    tileBalcony: 'Balcony',
    tileBalconySub: 'with a view of Pirin',
    tileKitchen: 'Kitchen',
    tileKitchenSub: 'with dining table',
    tileBathroom: 'Bathroom',
    tileBathroomSub: 'with shower',
    tileShuttle: 'Free gondola shuttle',
    tileShuttleSub: 'to Bansko',
    tileEv: 'Free gondola shuttle',
    tileEvSub: 'to Bansko',
    tileAc: '3 AC units',
    tileAcSub: 'across the whole floor',
    tileWifiSub: '100 Mbps',

    // Hero
    heroValue: `Katarino · floor of a house · up to ${SITE_CONFIG.property.maxGuests} guests`,
    chipBedrooms: '2 bedrooms',
    chipArea: `${SITE_CONFIG.property.areaSqm} m²`,
    chipWifi: 'Wi-Fi 100 Mbps',

    // Booking card / calculator
    labelCheckin: 'Arrival',
    labelCheckout: 'Departure',
    labelGuests: 'Guests',
    labelAdults: 'Adults',
    labelChildren: 'Children',
    guestFewerAdults: 'One fewer adult',
    guestMoreAdults: 'One more adult',
    guestFewerChildren: 'One fewer child',
    guestMoreChildren: 'One more child',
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
    bookingPromoNeedMinNights:
      'Holiday promo needs at least {nights} nights · book by 31 Jan',
    bookingLeadNote: 'Bookings at least {days} days before arrival',
    bookingMinStayNote: 'Minimum {nights} nights',
    bookingStayRules: 'Minimum {min} nights · −{weekPct}% from {weekNights} · −{monthPct}% from {monthNights}',
    bookingPromoTag: '−{amount}/night when booked by {until}',
    bookingPromoWith: 'With the promotion: {promo} until {until}, {next} from {from}',
    heroPromoBadgePhone: 'Promotion −{amount}/night',
    bookingPromoTitle: 'Holiday promo',
    bookingPromoLineLabel: 'Holiday promo (−€50 per night)',
    formPromoSummaryChip: 'Promo: book by 31 Jan',
    bookingPromoDescriptionStacks:
      '−{perNight}/night, book by {until}, minimum {minNights} nights, stacks with long-stay discounts.',
    bookingPromoDescriptionNoStacks:
      '−{perNight}/night, book by {until}, minimum {minNights} nights.',
    totalLabel: 'Total',
    selectDatesPrompt: 'Select dates to see your total',
    noDatesLink: 'No dates yet? Ask a question',
    formDatesNotSure: 'Dates: not sure yet',
    promoCodePlaceholder: 'Promo code',
    availabilityPromise: `${SITE_CONFIG.host.nameEn} confirms availability ${SITE_CONFIG.host.replyTimeEn}`,
    directNoFeeNote: 'Direct request · Zero platform fees',
    rateSplitNote: 'Includes the rate update on 1 February 2027.',
    checkPriceTitle: 'Your stay total',
    sendRequestBtn: 'Send enquiry',
    replyPromiseFooter: `${SITE_CONFIG.host.nameEn} will reply ${SITE_CONFIG.host.replyTimeEn}`,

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
    villaTitle: 'The home',
    villaLead:
      'A floor of a house with its own entrance, for up to 8 guests with a fireplace, Pirin views and fast Wi-Fi — quietly situated in Katarino, between Razlog and Bansko.',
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
        img: '/img/thumbs/living-room-fireplace.webp',
        title: 'Living room',
        desc: 'Bright open-plan living room with custom timber furnishings, a stone fireplace and full-height Pirin views.',
        tags: ['Wood fireplace', 'Panoramic windows'],
      },
      {
        photoIndex: 2,
        img: '/img/thumbs/bedroom-1.webp',
        title: 'Bedroom 1',
        desc: 'Generous bedroom with a super king size bed, two pull-out children’s beds and a large wardrobe.',
        tags: ['Private balcony', 'Up to 2 adults + 2 children'],
      },
      {
        photoIndex: 4,
        img: '/img/thumbs/bedroom-2.webp',
        title: 'Bedroom 2',
        desc: 'Warm timber-ceiling bedroom with a super king size bed, two pull-out children’s beds and ample luggage space.',
        tags: ['Up to 2 adults + 2 children', 'Large wardrobe'],
      },
      {
        photoIndex: 6,
        img: '/img/thumbs/kitchen.webp',
        title: 'Kitchen',
        desc: 'Fully equipped kitchenette with induction hob, oven and a large solid-wood dining table for the whole group.',
        tags: ['Induction hob & oven', 'Large dining table'],
      },
      {
        photoIndex: 3,
        img: '/img/thumbs/bathroom.webp',
        title: 'Bathroom',
        desc: 'Smartly laid-out modern bathroom with a walk-in massage shower and a large heated illuminated mirror.',
        tags: ['Massage shower', 'Heated mirror'],
      },
      {
        photoIndex: 1,
        img: '/img/thumbs/balcony.webp',
        title: 'Balcony',
        desc: 'Spacious balcony with cushioned outdoor lounge seating overlooking the Pirin peaks and pine forest.',
        tags: ['Outdoor lounge seating', 'Pirin Mountain view'],
      },
    ],

    // Prices & Rules
    pricesTitle: 'Rates & house rules',
    pricesIntro:
      'Transparent direct rates for the whole floor (up to 8 guests) with zero booking-platform fees. Pick your dates to see the estimated total.',
    tierCurrentBadge: 'Until 31 January 2027',
    tierNextBadge: 'From 1 February 2027',
    tierNightlyLabel: 'Per night',
    tierWeeklyLabel: 'Weekly stay (7 nights)',
    tierMonthlyLabel: 'Monthly stay (30 nights)',
    tierChangeNotice:
      'From 1 February 2027 the rate updates to €350/night (7 nights €2,082.50, 30 nights €7,350). Stays crossing 1 February are calculated accurately night by night.',
    calcTitle: 'Stay total calculator',
    calcSubtitle:
      'The calendar marks dates you cannot book — choose open dates; the host still confirms personally.',
    rulesTitle: 'House rules & practical details',
    directTitle: 'Why book direct',
    directPoints: [
      {
        title: 'Talk to Miriana personally',
        text: 'The owner answers your questions about the villa, your stay and the area — no intermediary.',
      },
      {
        title: 'Reply within 2 hours',
        text: `We confirm availability and your stay total ${SITE_CONFIG.host.replyTimeEn}.`,
      },
      {
        title: 'No platform fees',
        text: 'Direct owner pricing with no booking-site commissions or markups.',
      },
    ],

    // Location
    locationTitle: 'Location',
    locationSubtitle:
      'Vista Villa is a floor of a house with its own entrance in Katarino, near Razlog and Bansko. Katarino complex, Razlog — about 12 km from the Bansko ski gondola.',
    locationComplexNote:
      'In the complex (paid, at the hotel): thermal pools and EV charging. Availability is not guaranteed.',
    eventsHomeLink: 'Events near Bansko and Razlog',
    footerGuidesHeading: 'Guides',
    footerLinkSki: 'Skiing in Bansko from Katarino',
    footerLinkGettingHere: 'Getting here from Sofia',
    footerLinkStays: 'Stays for a week or a month',
    openGoogleMaps: 'Open in Google Maps',
    openGoogleDirections: 'Directions',
    opensInNewTab: 'opens in new tab',
    mapEmbedTitle: 'Vista Villa on the map — Katarino',
    nearbyHeading: 'Nearby distances',
    locationChips: [
      { place: 'SPA area', dist: '100 m' },
      { place: 'Pool', dist: '120 m' },
      { place: 'Razlog', dist: '4.5 km' },
      { place: 'Free gondola shuttle', dist: 'about 12 km' },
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
      { place: 'Bansko & ski gondola', dist: 'about 12 km' },
    ],

    // Reviews
    reviewsTitle: 'Guest reviews',

    // Host & Enquiry
    hostBannerTitle: `Your host — ${SITE_CONFIG.host.nameEn}`,
    hostBannerBio: `I reply personally to every enquiry ${SITE_CONFIG.host.replyTimeEn} and am happy to help with details about the villa, your stay and the area.`,
    hostLanguagesLabel: `Languages: ${SITE_CONFIG.host.languagesEn}`,
    hostCallBtn: 'Call',
    hostCardRole: `${SITE_CONFIG.host.nameEn}, your host`,
    hostBio:
      "Hi, I'm Miriana! Write or call me directly: no middlemen and no fees. I reply personally within 2 hours, in Bulgarian or English. I'm happy to share tips for the Bansko and Razlog area and help you plan your stay. — Miriana",
    hostImageAlt: `Portrait of ${SITE_CONFIG.host.nameEn}, host of Vista Villa`,
    hostCardNote: 'Phone or form — straight to your host, no agents or commissions.',

    formTitle: 'Enquiry',
    formTitleWithDates: 'Enquiry for these dates',
    formRequiredHint: '* required field',
    formNameLabel: 'Name',
    formNamePlaceholder: 'Your name',
    formContactLabel: 'Phone or email',
    formContactPlaceholder: 'Phone or email',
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
    errMinStay: 'The minimum stay is 2 nights.',
    errNameRequired: 'Please enter your name.',
    errContactRequired: 'Please enter a phone number or email.',
    errContactInvalid: 'Please enter a valid phone number or email address.',
    errSubmitFailed:
      'We received too many requests in a short time. Please wait a moment and try again, or tap “Call Miriana” to phone directly.',
    errServerFailed:
      'The server could not accept your enquiry. Try again in a minute, or tap “Call Miriana” to phone.',
    errNetwork:
      'Could not reach the server. Check your internet and try again, or tap “Call Miriana” to phone.',
    errRetryBtn: 'Try again',

    // Confirmation
    confirmHeading: 'We received your request',
    confirmSuccessLead: `Your enquiry has been sent. ${SITE_CONFIG.host.nameEn} will reply within 2 hours.`,
    confirmBody: (range, nightsText, totalStr) =>
      `Your enquiry for ${range} (${nightsText}, estimated ${totalStr}) has been sent. ${SITE_CONFIG.host.nameEn} will confirm availability and reply ${SITE_CONFIG.host.replyTimeEn}.`,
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
      'We count visits to this site only as daily totals. The counter uses no cookies and does not store IP addresses. If a technical error occurs, the server may record your IP address in its error log.',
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

/** Compact guest line for the phone booking form: "2 възрастни · 0 деца". */
export function formatGuestsCompactParts(adults, children, lang = 'bg') {
  if (lang === 'bg') {
    return {
      adults: `${adults} ${adults === 1 ? 'възрастен' : 'възрастни'}`,
      children: `${children} ${children === 1 ? 'дете' : 'деца'}`,
    };
  }
  return {
    adults: `${adults} ${adults === 1 ? 'adult' : 'adults'}`,
    children: `${children} ${children === 1 ? 'child' : 'children'}`,
  };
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
export function formatBookingPromoLineParts(discountEur, lang = 'bg', short = false) {
  const dict = TRANSLATIONS[lang] || TRANSLATIONS.bg;
  return {
    left: short ? dict.bookingPromoTitle : dict.bookingPromoLineLabel,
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

export function formatMinStayNote(nights, lang = 'bg') {
  const dict = TRANSLATIONS[lang] || TRANSLATIONS.bg;
  return (dict.bookingMinStayNote || '').replace(/\{nights\}/g, String(nights));
}

export function formatBookingCalendarRules(minNights, leadDays, lang = 'bg') {
  const minStay = formatMinStayNote(minNights, lang);
  const lead = formatBookingLeadNote(leadDays, lang);
  if (minStay && lead) return `${minStay} · ${lead}`;
  return minStay || lead;
}

export function formatStayRulesLine(minNights, weekNights, weekPct, monthNights, monthPct, lang = 'bg') {
  const dict = TRANSLATIONS[lang] || TRANSLATIONS.bg;
  return (dict.bookingStayRules || '')
    .replace(/\{min\}/g, String(minNights))
    .replace(/\{weekNights\}/g, String(weekNights))
    .replace(/\{weekPct\}/g, String(weekPct))
    .replace(/\{monthNights\}/g, String(monthNights))
    .replace(/\{monthPct\}/g, String(monthPct));
}

export function formatHeroPromoBadgePhone(perNight, lang = 'bg') {
  const dict = TRANSLATIONS[lang] || TRANSLATIONS.bg;
  if (!(perNight > 0)) return '';
  return (dict.heroPromoBadgePhone || '').replace(/\{amount\}/g, formatPromoPerNightAmount(perNight, lang));
}

export function formatCompactPromoTag(perNight, untilIso, lang = 'bg') {
  const dict = TRANSLATIONS[lang] || TRANSLATIONS.bg;
  if (!(perNight > 0) || !untilIso) return '';
  return (dict.bookingPromoTag || '')
    .replace(/\{amount\}/g, formatPromoPerNightAmount(perNight, lang))
    .replace(/\{until\}/g, formatPromoUntilShort(untilIso, lang));
}

export function formatDayMonthLong(iso, lang = 'bg') {
  const dt = parseIsoDate(iso);
  if (!dt) return '';
  const locale = lang === 'en' ? 'en-GB' : 'bg-BG';
  return new Intl.DateTimeFormat(locale, {
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  }).format(dt);
}

/**
 * Compact “With the promotion” line.
 * stayUntilIso is the last stay night at the current rate (day before rateChangeDate),
 * not the promo booking deadline.
 * @param {{ promoRate: number, stayUntilIso?: string, nextRate?: number, fromIso?: string, lang?: string, afterRateChange?: boolean }} opts
 */
export function compactPromoWithParts({
  promoRate,
  stayUntilIso,
  nextRate,
  fromIso,
  lang = 'bg',
  afterRateChange = false,
} = {}) {
  if (!(promoRate > 0)) return null;
  const lead = lang === 'en' ? 'With the promotion:' : 'С промоцията:';
  if (afterRateChange) {
    return { mode: 'current-only', lead, promo: formatEur(promoRate, lang) };
  }
  if (!stayUntilIso || !fromIso || !(nextRate > 0)) return null;
  return {
    mode: 'split',
    lead,
    promo: formatEur(promoRate, lang),
    untilWord: lang === 'en' ? 'until' : 'до',
    until: formatDayMonthLong(stayUntilIso, lang),
    next: formatEur(nextRate, lang),
    fromWord: lang === 'en' ? 'from' : 'от',
    from: formatDayMonthLong(fromIso, lang),
  };
}
