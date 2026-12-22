plugins { id("com.android.application") }

android {
    namespace = "com.dotmoon.moonwalk"
    compileSdk { version = release(36) { minorApiLevel = 1 } }
    defaultConfig {
        applicationId = "com.dotmoon.moonwalk"
        minSdk = 30 // the first Android that lets an accessibility service take a picture of the screen
        targetSdk = 36
        versionCode = 8
        versionName = "0.4.0"
        // Both are public by design. Row Level Security protects the data.
        buildConfigField("String", "SERVER", "\"https://fylqlenmittrkeksbmyw.supabase.co\"")
        buildConfigField("String", "KEY", "\"sb_publishable_Y5QWrq6JsFb824tDzddhzQ_rqTtEWPU\"")
    }
    defaultConfig {
        // The edition DotMoon gives to friends: it comes wrapped, and it speaks Portuguese until you choose.
        buildConfigField("boolean", "GIFT", providers.gradleProperty("gift").isPresent.toString())
    }
    signingConfigs {
        // Whoever holds this key can update the app, so it is never in the repository.
        create("ours") {
            providers.environmentVariable("MOONWALK_KEYSTORE").orNull?.let {
                storeFile = file(it)
                storePassword = System.getenv("MOONWALK_KEYSTORE_PASSWORD")
                keyAlias = "moonwalk"
                keyPassword = storePassword
            }
        }
    }
    buildTypes {
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "keep.pro")
            signingConfig = signingConfigs[if (System.getenv("MOONWALK_KEYSTORE") != null) "ours" else "debug"]
        }
        debug {
            // Only the test build can be pointed at a test server.
            providers.gradleProperty("server").orNull?.let { buildConfigField("String", "SERVER", "\"$it\"") }
        }
    }
    // The interface is the same one the Windows app draws.
    sourceSets["main"].assets.directories += "../../app/ui"
    buildFeatures { buildConfig = true }
    compileOptions { sourceCompatibility = JavaVersion.VERSION_17; targetCompatibility = JavaVersion.VERSION_17 }
    testOptions { unitTests.isReturnDefaultValues = true }
}

dependencies {
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.11.0")
    implementation("com.squareup.okhttp3:okhttp:5.3.2")
    testImplementation("junit:junit:4.13.2")
    testImplementation("org.json:json:20260814")
    testImplementation("org.jetbrains.kotlinx:kotlinx-coroutines-test:1.11.0")
}
