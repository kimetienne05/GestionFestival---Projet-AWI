/** Zone du plan à créer ou à modifier (BF3) : emplacement physique rattaché à une zone tarifaire. */
export interface NouvelleZonePlan {
  nom: string;
  nbTables: number;
  zoneTarifaireId: number; // zone tarifaire du même festival
}

/** Zone du plan (GET /festivals/:id/zones-plan, public) : ni prix, ni information commerciale. */
export interface ZonePlan extends NouvelleZonePlan {
  id: number;
}
