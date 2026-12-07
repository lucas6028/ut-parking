/** Campus titles and street-level viewpoints (lat/lon of the reference photo spots, heading in degrees). */
export const CAMPUS_INFO = {
  boai: {
    title: '博愛校區',
    address: '臺北市中正區愛國西路 1 號',
    street: [
      { id: 'gate', label: '大門・愛國西路', lat: 25.0353517, lon: 121.5138643, heading: 12, pitch: 7, back: 13 },
      { id: 'chongqing', label: '重慶南路・勤樸樓', lat: 25.0364294, lon: 121.5125243, heading: 55, pitch: 12 },
      { id: 'gongyuan', label: '公園路・公誠樓', lat: 25.0363798, lon: 121.5150903, heading: 265, pitch: 12 },
      { id: 'library', label: '愛國西路・圖書館', lat: 25.0354778, lon: 121.5129683, heading: 5, pitch: 12, back: 9 },
      { id: 'corner', label: '公園路口・中正堂', lat: 25.0352736, lon: 121.5146556, heading: 320, pitch: 14 },
    ],
  },
  tianmu: {
    title: '天母校區',
    address: '臺北市士林區忠誠路二段 101 號',
    street: [
      { id: 'north', label: '207巷・體育館', lat: 25.1162828, lon: 121.5355487, heading: 205, pitch: 10, back: 4, side: 7 },
      { id: 'east', label: '士東路299巷・詩欣館', lat: 25.1152238, lon: 121.5376054, heading: 265, pitch: 14, back: 14 },
      { id: 'south', label: '士東路・網球場', lat: 25.1132625, lon: 121.5365814, heading: 15, pitch: 9, back: 15 },
      { id: 'admin', label: '行政大樓', lat: 25.1161302, lon: 121.5376011, heading: 245, pitch: 22, back: 8 },
    ],
  },
};
