// Grand Rapids Happenings — Classes & Creative Studios directory
// Primary URLs live-verified on 2026-12-25. Always confirm current schedules with each studio.

const CLASSES_GROUPS = [
  { id: 'painting', label: 'Painting & DIY', fullLabel: 'Painting & DIY Crafts', note: '' },
  { id: 'pottery', label: 'Pottery & Ceramics', fullLabel: 'Pottery & Ceramics', note: '' },
  { id: 'woodworking', label: 'Woodworking & Makerspaces', fullLabel: 'Woodworking & Makerspaces', note: '' },
  { id: 'glass-jewelry', label: 'Glass & Jewelry', fullLabel: 'Glass & Jewelry Making', note: '' },
  { id: 'fiber-candles', label: 'Fiber Arts & Candles', fullLabel: 'Fiber Arts & Candle Making', note: '' },
  { id: 'community', label: 'Community Arts', fullLabel: 'Community Art Organizations', note: 'Rotating offerings' }
];

const CLASSES_STUDIOS = [
  // Painting & DIY Crafts (5)
  {
    id: 'three-blue-brushes',
    name: 'Three Blue Brushes',
    group: 'painting',
    area: 'Grand Rapids',
    offerings: 'Painting, jewelry, home décor, crafts',
    url: 'https://www.threebluebrushes.com/',
    verifiedAt: '2026-12-25'
  },
  {
    id: 'brush-studio',
    name: 'Brush Studio',
    group: 'painting',
    area: 'Downtown GR',
    offerings: 'Canvas painting, paint and sip',
    url: 'https://www.brushgr.com/',
    verifiedAt: '2026-12-25'
  },
  {
    id: 'painting-with-a-twist-alpine',
    name: 'Painting with a Twist',
    group: 'painting',
    area: 'Alpine Avenue',
    offerings: 'Painting, seasonal crafts',
    url: 'https://www.paintingwithatwist.com/studio/grand-rapids/',
    verifiedAt: '2026-12-25'
  },
  {
    id: 'roeda-studio',
    name: 'Roeda Studio',
    group: 'painting',
    area: 'Grand Rapids',
    offerings: 'Painting decorative metal art',
    url: 'https://roedastudio.com/pages/painting-workshops',
    verifiedAt: '2026-12-25'
  },
  {
    id: 'hammer-and-stain-west-michigan',
    name: 'Hammer & Stain West Michigan',
    group: 'painting',
    area: 'Grandville',
    offerings: 'Wood signs, resin, sea glass, home décor',
    url: 'https://hammerandstainwestmichigan.com/',
    verifiedAt: '2026-12-25'
  },

  // Pottery & Ceramics (11)
  {
    id: 'the-mud-room',
    name: 'The Mud Room',
    group: 'pottery',
    area: "Knapp's Corner",
    offerings: 'Pottery painting, glass fusing, clay',
    url: 'https://www.themudroom.com/',
    verifiedAt: '2026-12-25'
  },
  {
    id: 'the-clayground',
    name: 'The Clayground',
    group: 'pottery',
    area: 'West Side GR',
    offerings: 'Wheel throwing, handbuilding',
    url: 'https://claygroundgr.com/',
    verifiedAt: '2026-12-25'
  },
  {
    id: 'pottery-lane',
    name: 'Pottery Lane',
    group: 'pottery',
    area: 'Standale area',
    offerings: 'Pottery workshops',
    url: 'https://potterylanegr.com/',
    verifiedAt: '2026-12-25'
  },
  {
    id: 'earthbound-ceramics',
    name: 'Earthbound Ceramics',
    group: 'pottery',
    area: 'Grand Rapids',
    offerings: 'Pottery classes',
    url: 'https://www.earthboundgr.com/',
    verifiedAt: '2026-12-25'
  },
  {
    id: 'eastown-pottery',
    name: 'Eastown Pottery',
    group: 'pottery',
    area: 'Eastown',
    offerings: 'Wheel throwing, ceramics',
    url: 'https://www.eastownpottery.com/',
    verifiedAt: '2026-12-25'
  },
  {
    id: 'selah-studio',
    name: 'Selah Studio',
    group: 'pottery',
    area: 'Downtown GR',
    offerings: 'Pottery classes',
    url: 'https://www.selahstudiogr.com/art-classes',
    verifiedAt: '2026-12-25'
  },
  {
    id: 'sweda-studio',
    name: 'Sweda Studio',
    group: 'pottery',
    area: 'Grand Rapids',
    offerings: 'Ceramics classes',
    url: 'https://www.swedastudio.com/',
    verifiedAt: '2026-12-25'
  },
  {
    id: 'grand-rapids-pottery',
    name: 'Grand Rapids Pottery',
    group: 'pottery',
    area: 'Creston',
    offerings: 'Community pottery studio',
    url: 'https://thegrandrapidspottery.com/',
    verifiedAt: '2026-12-25'
  },
  {
    id: 'paint-a-pot-holland',
    name: 'Paint a Pot',
    group: 'pottery',
    area: 'Holland',
    offerings: 'Pottery painting',
    url: 'https://www.paintapot.net/',
    verifiedAt: '2026-12-25'
  },
  {
    id: 'off-the-beaten-paff-pottery',
    name: 'Off the Beaten Paff Pottery',
    group: 'pottery',
    area: 'Holland',
    offerings: 'Pottery workshops',
    url: 'https://www.offthebeatenpaffpottery.com/',
    verifiedAt: '2026-12-25'
  },
  {
    id: 'your-plate-or-mine',
    name: 'Your Plate or Mine',
    group: 'pottery',
    area: 'Muskegon',
    offerings: 'Ceramics, painting, clay',
    url: 'https://yourplateormine.com/',
    verifiedAt: '2026-12-25'
  },

  // Woodworking & Makerspaces (2)
  {
    id: 'woodcraft-of-grand-rapids',
    name: 'Woodcraft of Grand Rapids',
    group: 'woodworking',
    area: 'Broadmoor Avenue',
    offerings: 'Woodturning, carving, woodburning',
    url: 'https://www.woodcraft.com/pages/store-classes/grand-rapids',
    verifiedAt: '2026-12-25'
  },
  {
    id: 'grand-river-makerspace',
    name: 'Grand River Makerspace',
    group: 'woodworking',
    area: 'Walker',
    offerings: 'Woodworking, laser engraving, CNC',
    url: 'https://grandrivermakerspace.org/',
    verifiedAt: '2026-12-25'
  },

  // Glass & Jewelry Making (4)
  {
    id: 'grand-rapids-glassblowing-studio',
    name: 'Grand Rapids Glassblowing Studio',
    group: 'glass-jewelry',
    area: 'Standale',
    offerings: 'Glassblowing experiences',
    note: 'Seasonal: closed until March 2027',
    url: 'https://grglassblowing.com/',
    verifiedAt: '2026-12-25'
  },
  {
    id: 'endcap-collective-sassy-glass',
    name: 'Endcap Collective / Sassy Glass',
    group: 'glass-jewelry',
    area: 'Grand Rapids',
    offerings: 'Stained glass workshops',
    url: 'https://www.endcapgr.com/',
    verifiedAt: '2026-12-25'
  },
  {
    id: 'the-hot-spot-metals-studio',
    name: 'The Hot Spot Metals Studio',
    group: 'glass-jewelry',
    area: 'Grand Rapids',
    offerings: 'Metalsmithing, jewelry making',
    url: 'https://www.thehotspotgr.com/classes-workshops',
    verifiedAt: '2026-12-25'
  },
  {
    id: 'studio-jsd',
    name: 'Studio JSD',
    group: 'glass-jewelry',
    area: 'Grand Haven',
    offerings: 'Jewelry making, metalworking',
    url: 'https://www.studiojsd.com/collections/classes',
    verifiedAt: '2026-12-25'
  },

  // Fiber Arts & Candle Making (4)
  {
    id: 'unwind-gr',
    name: 'Unwind GR',
    group: 'fiber-candles',
    area: 'Wealthy Street',
    offerings: 'Knitting, crochet',
    url: 'https://www.unwindgrstore.com/',
    verifiedAt: '2026-12-25'
  },
  {
    id: 'smith-owen-sewing-quilting',
    name: 'Smith-Owen Sewing & Quilting',
    group: 'fiber-candles',
    area: 'Grand Rapids',
    offerings: 'Sewing, quilting',
    url: 'https://www.smithowensew.com/',
    verifiedAt: '2026-12-25'
  },
  {
    id: 'wax-poetic-candle-bar',
    name: 'Wax Poetic Candle Bar',
    group: 'fiber-candles',
    area: 'Eastown',
    offerings: 'Custom candle making',
    url: 'https://www.waxpoeticcandlebar.com/',
    verifiedAt: '2026-12-25'
  },
  {
    id: 'sable-candle-co',
    name: 'Sable Candle Co.',
    group: 'fiber-candles',
    area: 'Wealthy Street',
    offerings: 'Candle making workshops',
    url: 'https://www.sablecandleco.com/',
    verifiedAt: '2026-12-25'
  },

  // Community Art Organizations (4 — rotating offerings)
  {
    id: 'grand-rapids-art-museum',
    name: 'Grand Rapids Art Museum',
    group: 'community',
    area: 'Downtown GR',
    offerings: 'Rotating studio workshops and adult art classes',
    url: 'https://www.artmuseumgr.org/adults',
    verifiedAt: '2026-12-25'
  },
  {
    id: 'lowell-arts',
    name: 'Lowell Arts',
    group: 'community',
    area: 'Lowell',
    offerings: 'Rotating community art classes and workshops',
    url: 'https://www.lowellarts.org/',
    verifiedAt: '2026-12-25'
  },
  {
    id: 'holland-area-arts-council',
    name: 'Holland Area Arts Council',
    group: 'community',
    area: 'Holland',
    offerings: 'Rotating adult and community art classes',
    url: 'https://hollandarts.org/adult-art-classes',
    verifiedAt: '2026-12-25'
  },
  {
    id: 'arts-council-of-white-lake-nuveen',
    name: 'Arts Council of White Lake – Nuveen Center',
    group: 'community',
    area: 'Whitehall',
    offerings: 'Rotating classes and visual arts workshops',
    url: 'https://www.artswhitelake.org/classes',
    verifiedAt: '2026-12-25'
  }
];

const CLASSES_MONITORED_SOURCES = [
  'Frederik Meijer Gardens',
  'Kent District Library',
  'Grand Rapids Public Library',
  'Local garden centers & florists',
  'Michigan State University Extension'
];
