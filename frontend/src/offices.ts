// WorkSafeBC offices, used for the "Assigned WorkSafeBC Office" dropdown.
// The id is what gets stored in the form; name and address are for display
// (and, later, for the distance lookups and location classification).

export interface Office {
  office_id: string;
  name: string;
  address: string;
  region: string;
  // Optional fixed coords. Backend fills these on demand for offices on the claim.
  lat?: number;
  lng?: number;
}

export const OFFICES: Office[] = [
  // Lower Mainland
  { office_id: "abbotsford", name: "Abbotsford", address: "2774 Trethewey Street, Abbotsford, B.C.", region: "Lower Mainland" },
  { office_id: "burnaby", name: "Burnaby", address: "Sperling Plaza, 450 - 6450 Roberts Street, Burnaby, B.C.", region: "Lower Mainland" },
  { office_id: "port-moody", name: "Port Moody", address: "210 - 220 Brew Street, Port Moody, B.C.", region: "Lower Mainland" },
  { office_id: "surrey", name: "Surrey", address: "Panorama Office Park, 100 - 5500 152 Street, Surrey, B.C.", region: "Lower Mainland" },
  { office_id: "richmond", name: "Vancouver - Richmond (Head office)", address: "Main Building, 6951 Westminster Highway, Richmond, B.C.", region: "Lower Mainland" },

  // Vancouver Island
  { office_id: "courtenay", name: "Courtenay", address: "801 30th Street, Courtenay, B.C.", region: "Vancouver Island" },
  { office_id: "nanaimo", name: "Nanaimo", address: "4980 Wills Road, Nanaimo, B.C.", region: "Vancouver Island" },
  { office_id: "victoria", name: "Victoria", address: "4514 Chatterton Way, Victoria, B.C.", region: "Vancouver Island" },

  // B.C. Interior
  { office_id: "kamloops", name: "Kamloops", address: "321 Battle Street, Kamloops, B.C.", region: "B.C. Interior" },
  { office_id: "kelowna", name: "Kelowna", address: "2300 Leckie Road, Kelowna, B.C.", region: "B.C. Interior" },
  { office_id: "nelson", name: "Nelson", address: "524 Kootenay Street, Nelson, B.C.", region: "B.C. Interior" },

  // B.C. North
  { office_id: "fort-st-john", name: "Fort St. John", address: "9924 107th Avenue, Fort St. John, B.C.", region: "B.C. North" },
  { office_id: "prince-george", name: "Prince George", address: "1066 Vancouver Street, Prince George, B.C.", region: "B.C. North" },
  { office_id: "terrace", name: "Terrace", address: "4450 Lakelse Avenue, Terrace, B.C.", region: "B.C. North" },
];

export const OFFICE_REGIONS = Array.from(new Set(OFFICES.map((o) => o.region)));

export const officeById = (office_id: string): Office | undefined =>
  OFFICES.find((office) => office.office_id === office_id);
