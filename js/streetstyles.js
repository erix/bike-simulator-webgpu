// What the buildings on Corvara's main street really look like: colours, storeys, balconies and signs,
// noted by eye from Mapillary street photos (September 2025, CC BY-SA 4.0). No photo is used as a texture.
export const STREET = {
  campolongo: [
   {at: [35.9, 3001.1], floors: 5, wall: "#f4f2ec", wood: "#7a3626", plaster: 1, balc: "wood", flowers: "#c0222c", roof: "#4b4a4c", shop: true, sign: "HOTEL POSTA ZIRM" },
   {at: [-32.8, 3214.0], floors: 4, wall: "#f4f2ec", wood: "#6a4530", plaster: 3, balc: "wood", shutters: "#8d5c3a", roof: "#4b4a4c", shop: true, sign: "SPORTING  RESIDENCE" },
   {at: [20.1, 3182.4], floors: 4, wall: "#f4f2ec", wood: "#a8693d", plaster: 1, balc: "wood", flowers: "#f2efe8", roof: "#4b4a4c", shop: true, sign: "VILLA TONY" },
   {at: [13.8, 3195.5], floors: 4, wall: "#f4f2ec", wood: "#a8693d", plaster: 1, balc: "wood", flowers: "#f2efe8", roof: "#4b4a4c", shop: true },
   {at: [13.8, 3215.3], floors: 3, wall: "#f4f2ec", wood: "#c48a55", plaster: 1, balc: "wood", roof: "#4b4a4c", shop: true, slope: 0.25 },
   {at: [5.3, 3221.6], floors: 4, wall: "#efe2c4", wood: "#8d5c3a", plaster: 2, balc: "wood", flowers: "#c0222c", roof: "#4b4a4c" },
   {at: [-3.6, 3246.9], floors: 4, wall: "#efe2c4", wood: "#8d5c3a", plaster: 2, balc: "wood", flowers: "#d4527a", roof: "#4b4a4c" },
   {at: [-6.0, 3278.1], floors: 3, wall: "#efe2c4", wood: "#c48a55", plaster: 1, balc: "wood", roof: "#4b4a4c", shop: true, slope: 0.22 },
   {at: [-17.2, 3318.8], floors: 3, wall: "#f4f2ec", wood: "#9a5436", plaster: 2, balc: "wood", flowers: "#d4527a", roof: "#8a4a36" },
   {at: [-32.7, 3350.1], floors: 3, wall: "#f4f2ec", wood: "#6a4530", plaster: 2, balc: "wood", roof: "#6e3b2c" },
   {at: [-21.7, 3358.7], floors: 3, wall: "#f4f2ec", wood: "#6a4530", plaster: 2, balc: "wood", roof: "#6e3b2c" },
   {at: [-45.6, 3414.5], floors: 4, wall: "#efe2c4", wood: "#c48a55", plaster: 1, balc: "wood", roof: "#6c6863" },
   {at: [29.5, 3154.1], floors: 3, wall: "#efe2c4", wood: "#6a4530", plaster: 1, balc: "wood", roof: "#4b4a4c" },
   {at: [36.8, 3115.6], floors: 4, wall: "#efe2c4", wood: "#8d5c3a", plaster: 3, balc: "wood", flowers: "#c0222c", roof: "#4b4a4c", sign: "Veneranda" },
   {at: [-18.7, 3118.2], floors: 4, wall: "#f4f2ec", wood: "#6a4530", plaster: 3, balc: "wood", flowers: "#c0222c", shutters: "#3f6b48", roof: "#4b4a4c", shop: true },
   {at: [-2.8, 3099.3], floors: 3, wall: "#3b332e", wood: "#3b332e", plaster: 1, balc: "lattice", roof: "#4b4a4c", shop: true },
   {at: [2.7, 3082.9], floors: 3, wall: "#e8c680", plaster: 1, balc: "wood", flowers: "#c0222c", shutters: "#8d5c3a", roof: "#6c6863" },
   {at: [5.5, 3040.2], floors: 3, wall: "#f4f2ec", wood: "#6a4530", plaster: 2, balc: "wood", flowers: "#c0222c", roof: "#4b4a4c", shop: true },
   {at: [-10.2, 3021.6], floors: 4, wall: "#f4f2ec", wood: "#6a4530", plaster: 3, balc: "wood", roof: "#4b4a4c", shop: true },
   {at: [75.4, 3067.8], floors: 5, wall: "#efe2c4", wood: "#6a4530", plaster: 1, balc: "wood", flowers: "#c0222c", roof: "#4b4a4c", shop: true },
   {at: [0.1, 2973.1], floors: 5, wall: "#f4f2ec", wood: "#c48a55", plaster: 1, balc: "glass", roof: "#4b4a4c", shop: true }
  ],
  falzarego: [
   {"at": [10262.6, -159.2], "floors": 3, "wall": "#ecd9a0", "plaster": 1, "balc": "none", "roof": "#5a463c", "shutters": "#5e4030", "shop": true},
   {"at": [10288.8, -166.3], "floors": 3, "wall": "#ecd9a0", "plaster": 1, "balc": "none", "roof": "#5a463c", "shutters": "#5e4030"},
   {"at": [10288.4, -116.2], "floors": 3, "wall": "#f4f2ec", "plaster": 1, "balc": "none", "roof": "#4b4a4c", "wood": "#5a463c", "shutters": "#4f7a5e"}
  ],
  valparola: [
   {"at": [8686.3, 1296.8], "floors": 3, "wall": "#f4f2ec", "plaster": 2, "balc": "wood", "roof": "#4b4a4c", "wood": "#8d5c3a", "shutters": "#5e4030"}
  ]
};

// Villages where the photos show a shared local style: every other house within `r` metres takes one of these.
export const AREAS = {
 "campolongo": [
  {
   "at": [
    15.3,
    -2467.1
   ],
   "r": 460,
   "looks": [
    {
     "wall": "#f4f2ec",
     "plaster": 2,
     "balc": "wood",
     "roof": "#66605a",
     "wood": "#f0bc7c",
     "flowers": "#c0222c"
    },
    {
     "wall": "#efe2c4",
     "plaster": 2,
     "balc": "wood",
     "roof": "#4b4a4c",
     "wood": "#9a6c4c",
     "flowers": "#c0222c"
    },
    {
     "wall": "#f4f2ec",
     "plaster": 2,
     "balc": "wood",
     "roof": "#5a463c",
     "wood": "#dc9a60"
    },
    {
     "wall": "#efe2c4",
     "plaster": 3,
     "balc": "wood",
     "roof": "#66605a",
     "wood": "#9a6c4c"
    }
   ]
  }
 ],
 "livinallongo": [
  {
   "at": [
    15.3,
    -2467.1
   ],
   "r": 460,
   "looks": [
    {
     "wall": "#f4f2ec",
     "plaster": 2,
     "balc": "wood",
     "roof": "#66605a",
     "wood": "#f0bc7c",
     "flowers": "#c0222c"
    },
    {
     "wall": "#efe2c4",
     "plaster": 2,
     "balc": "wood",
     "roof": "#4b4a4c",
     "wood": "#9a6c4c",
     "flowers": "#c0222c"
    },
    {
     "wall": "#f4f2ec",
     "plaster": 2,
     "balc": "wood",
     "roof": "#5a463c",
     "wood": "#dc9a60"
    },
    {
     "wall": "#efe2c4",
     "plaster": 3,
     "balc": "wood",
     "roof": "#66605a",
     "wood": "#9a6c4c"
    }
   ]
  },
  {
   "at": [
    6143.3,
    -4300.7
   ],
   "r": 520,
   "looks": [
    {
     "wall": "#efd28c",
     "plaster": 1,
     "balc": "none",
     "roof": "#4b4a4c",
     "shutters": "#5e4030"
    },
    {
     "wall": "#efe2c4",
     "plaster": 1,
     "balc": "none",
     "roof": "#4b4a4c",
     "shutters": "#5e4030"
    },
    {
     "wall": "#d98a5e",
     "plaster": 1,
     "balc": "none",
     "roof": "#4b4a4c",
     "shutters": "#5e4030"
    },
    {
     "wall": "#f4f2ec",
     "plaster": 1,
     "balc": "none",
     "roof": "#4b4a4c",
     "shutters": "#5e4030"
    },
    {
     "wall": "#efd28c",
     "plaster": 3,
     "balc": "none",
     "roof": "#4b4a4c",
     "wood": "#6a4530",
     "shutters": "#5e4030"
    }
   ]
  }
 ],
 "valparola": [
  {
   "at": [
    4213.0,
    5834.3
   ],
   "r": 900,
   "looks": [
    {
     "wall": "#f4f2ec",
     "plaster": 2,
     "balc": "wood",
     "roof": "#5a463c",
     "wood": "#f0bc7c"
    },
    {
     "wall": "#f4f2ec",
     "plaster": 2,
     "balc": "wood",
     "roof": "#4b4a4c",
     "wood": "#c0875a",
     "flowers": "#c0222c"
    },
    {
     "wall": "#efe2c4",
     "plaster": 2,
     "balc": "wood",
     "roof": "#4b4a4c",
     "wood": "#f0bc7c"
    }
   ]
  }
 ],
 "labadia": [
  {
   "at": [
    4213.0,
    5834.3
   ],
   "r": 900,
   "looks": [
    {
     "wall": "#f4f2ec",
     "plaster": 2,
     "balc": "wood",
     "roof": "#5a463c",
     "wood": "#f0bc7c"
    },
    {
     "wall": "#f4f2ec",
     "plaster": 2,
     "balc": "wood",
     "roof": "#4b4a4c",
     "wood": "#c0875a",
     "flowers": "#c0222c"
    },
    {
     "wall": "#efe2c4",
     "plaster": 2,
     "balc": "wood",
     "roof": "#4b4a4c",
     "wood": "#f0bc7c"
    }
   ]
  },
  {
   "at": [
    2221.4,
    7034.5
   ],
   "r": 520,
   "looks": [
    {
     "wall": "#f4f2ec",
     "plaster": 2,
     "balc": "wood",
     "roof": "#5a463c",
     "wood": "#dc9a60",
     "flowers": "#c0222c"
    },
    {
     "wall": "#efe2c4",
     "plaster": 2,
     "balc": "wood",
     "roof": "#4b4a4c",
     "wood": "#c0875a",
     "flowers": "#c0222c"
    },
    {
     "wall": "#f0bc7c",
     "plaster": 2,
     "balc": "wood",
     "roof": "#4b4a4c",
     "wood": "#f0bc7c"
    },
    {
     "wall": "#f4f2ec",
     "plaster": 2,
     "balc": "wood",
     "roof": "#4b4a4c",
     "wood": "#9a6c4c",
     "flowers": "#c0222c"
    }
   ]
  }
 ]
};
