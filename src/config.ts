/* Pilot settings. The money figures are working assumptions until the team confirms them. */

/** Baht the customer pays for a rider delivery. */
export const DELIVERY_FEE = 20;
/** Part of DELIVERY_FEE that goes to the rider. */
export const RIDER_SHARE = 15;
/** KepTok's cut of each sale. */
export const COMMISSION = 0.15;
/** Donations close at this Bangkok hour so the food still reaches a drop-off point the same day. */
export const DONATE_CUTOFF_HOUR = 21;
/** Riders only cover this radius around campus. */
export const DELIVERY_RADIUS_KM = 8;
/** Boxes one user may post per day. Keeps a public demo from flooding the list. */
export const MAX_POSTS_PER_DAY = 5;
/** Donations one user may record per day, for the same reason. */
export const MAX_DONATIONS_PER_DAY = 5;
/** Hours after a rider accepts before the customer may cancel, so a vanished rider cannot trap a booking. */
export const RIDER_TIMEOUT_HOURS = 2;
/** Pickup windows a shop can choose, Bangkok time. */
export const SLOTS = [
	"16:00-17:00",
	"17:00-18:00",
	"18:00-19:00",
	"19:00-20:00",
	"20:00-21:00",
	"21:00-22:00",
];

export const ZONES = [
	{ name: "ใน มธ.", lat: 14.0728, lng: 100.6069 },
	{ name: "เชียงราก", lat: 14.0553, lng: 100.5928 },
	{ name: "ตลาดไท", lat: 14.0815, lng: 100.6183 },
];
export const AREAS = ZONES.map((z) => z.name);
export const CAMPUS = ZONES[0];

/** Placeholders until real foundations sign up. */
export const DONATION_POINTS = ["จุดรับตัวอย่าง A", "จุดรับตัวอย่าง B"];
