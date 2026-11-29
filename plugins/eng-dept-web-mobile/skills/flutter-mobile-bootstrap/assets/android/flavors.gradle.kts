// Paste the block into android { } of android/app/build.gradle.kts, next to defaultConfig.
// Flavor names are development/staging/production: Gradle rejects names that start with "test".
    flavorDimensions += "environment"
    productFlavors {
        create("development") {
            dimension = "environment"
            applicationIdSuffix = ".dev"
            manifestPlaceholders["appLabel"] = "App Dev"
        }
        create("staging") {
            dimension = "environment"
            applicationIdSuffix = ".staging"
            manifestPlaceholders["appLabel"] = "App Staging"
        }
        create("production") {
            dimension = "environment"
            manifestPlaceholders["appLabel"] = "App"
        }
    }
// In android/app/src/main/AndroidManifest.xml set android:label="${appLabel}".
