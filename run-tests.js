const { exec } = require('child_process');
exec('npx jest --runInBand', { cwd: 'e:\\DriftGuard' }, (error, stdout, stderr) => {
  console.log('STDOUT:', stdout);
  console.log('STDERR:', stderr);
  if (error) console.log('ERROR:', error);
});