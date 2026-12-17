const { execSync } = require('child_process');
const result = execSync('node ./node_modules/.bin/jest --runInBand --no-cache', { cwd: 'e:\\DriftGuard', stdio: 'pipe' });
process.stdout.write(result.stdout.toString());
process.stderr.write(result.stderr.toString());
process.exit(result.status);