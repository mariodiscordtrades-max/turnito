// shortcut: @capacitor-community/contacts 8.0.0 usa 'proguard-android.txt', que el Gradle actual rechaza.
// Lo cambiamos al instalar; quitar cuando el plugin publique una versión arreglada.
const fs = require('fs');
const f = require.resolve('@capacitor-community/contacts/package.json').replace(/package\.json$/, 'android/build.gradle');
const s = fs.readFileSync(f, 'utf8');
fs.writeFileSync(f, s.replace("getDefaultProguardFile('proguard-android.txt')", "getDefaultProguardFile('proguard-android-optimize.txt')"));
