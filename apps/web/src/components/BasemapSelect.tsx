export type Basemap = "streets" | "terrain" | "aerial" | "other";

interface Props {
  value: Basemap;
  onChange: (base: Exclude<Basemap, "other">) => void;
  thai: boolean;
}

export function BasemapSelect({ value, onChange, thai }: Props) {
  return (
    <select className="basemap-select" aria-label={thai ? "แผนที่พื้นฐาน" : "Basemap"} value={value}
      onChange={({ target }) => {
        if (target.value === "streets" || target.value === "terrain" || target.value === "aerial") onChange(target.value);
      }}>
      <option value="streets">{thai ? "ถนน" : "Streets"}</option>
      <option value="terrain">{thai ? "ภูมิประเทศ" : "Terrain"}</option>
      <option value="aerial">{thai ? "ภาพถ่าย" : "Aerial"}</option>
      {value === "other" && <option value="other" disabled>{thai ? "ภาพอื่น" : "Other imagery"}</option>}
    </select>
  );
}

export function TerrainSource({ thai }: { thai: boolean }) {
  return (
    <details className="terrain-source">
      <summary>{thai ? "เส้นชั้นความสูงและแหล่งข้อมูล" : "Contours and sources"}</summary>
      <ul>
        <li>{thai ? "เส้นหลัก 100 ม. เส้นย่อย 25 ม. เมื่อซูมเข้า (ระดับ 12 ขึ้นไป)" : "100 m index lines. 25 m detail at zoom 12 and above."}</li>
        <li>{thai ? "แบบจำลองพื้นผิว 30 ม. (EGM2008) ครอบคลุมพื้นที่นำร่อง เส้นชั้นความสูงไม่บอกความลึกน้ำ" : "30 m surface model (EGM2008) in the pilot area. Contours show elevation. Use surveyed levels on the coastal plain."}</li>
        <li>{thai ? "ขอบลุ่มน้ำย่อยแบบเส้นประจาก HydroBASINS" : "Dashed lines mark HydroBASINS sub-basins."}</li>
      </ul>
      <p>Produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA. All rights reserved.</p>
      <p>The organisations in charge of the Copernicus programme by law or by delegation do not incur any liability for any use of the Copernicus WorldDEM-30.</p>
      <p><a href="https://registry.opendata.aws/copernicus-dem/">Copernicus DEM</a> · <a href="https://www.hydrosheds.org/products/hydrobasins">HydroBASINS</a></p>
    </details>
  );
}
