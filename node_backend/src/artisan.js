const Artisan = require('./utils/Artisan');

/**
 * Artisan CLI Entry Point
 * Processes command line arguments to run maintenance tasks.
 */
const command = process.argv[2];

const run = async () => {
    switch (command) {
        case 'optimize:clear':
            await Artisan.clearAll();
            break;
        
        case 'help':
        default:
            console.log('Available commands:');
            console.log('  optimize:clear    - Clear uploads, logs, and internal cache');
            break;
    }
    process.exit(0);
};

run();

/**
 * SUMMARY:
 * This file allows running system commands via the terminal, 
 * e.g., `node src/artisan.js optimize:clear`.
 */
