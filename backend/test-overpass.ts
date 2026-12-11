import { fetchOverpass } from './src/services/overpassPlaces.ts';

fetchOverpass(11.30, 106.10, 3000)
  .then(result => {
    console.log('THANH CONG:', result.data.length, 'dia diem');
  })
  .catch(error => {
    console.error('LOI:', error.message);
  });
