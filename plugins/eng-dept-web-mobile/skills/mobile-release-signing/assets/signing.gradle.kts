// Paste into android { } of app/build.gradle.kts. Values come from the CI secret store as env variables.
// A release build without them fails instead of silently using the debug key.
    signingConfigs {
        create("upload") {
            storeFile = System.getenv("ANDROID_UPLOAD_KEYSTORE_FILE")?.let { file(it) }
            storePassword = System.getenv("ANDROID_UPLOAD_KEYSTORE_PASSWORD")
            keyAlias = System.getenv("ANDROID_UPLOAD_KEY_ALIAS")
            keyPassword = System.getenv("ANDROID_UPLOAD_KEY_PASSWORD")
        }
    }
    buildTypes {
        getByName("release") {
            signingConfig = signingConfigs.getByName("upload")
        }
    }
// Add after the android { } block:
// gradle.taskGraph.whenReady {
//     val release = allTasks.any { it.name.matches(Regex("(bundle|assemble|package).*Release")) }
//     if (release && System.getenv("ANDROID_UPLOAD_KEYSTORE_FILE").isNullOrEmpty()) {
//         throw GradleException("ANDROID_UPLOAD_KEYSTORE_FILE is not set: refusing an unsigned release")
//     }
// }
