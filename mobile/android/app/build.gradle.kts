import java.util.Properties

plugins {
    id("com.android.application")
    id("kotlin-android")
    // The Flutter Gradle Plugin must be applied after the Android and Kotlin Gradle plugins.
    id("dev.flutter.flutter-gradle-plugin")
}

// Written by tool/brand.dart from the brand file. Without it the default brand is built.
val brand = Properties().apply { rootProject.file("../.brand/android.properties").takeIf { it.exists() }?.reader()?.use { load(it) } }
fun brand(key: String, or: String = "") = brand.getProperty(key)?.takeIf { it.isNotEmpty() } ?: or
val signing = Properties().apply { rootProject.file("key.properties").takeIf { it.exists() }?.reader()?.use { load(it) } }

android {
    namespace = "com.example.crm_agent"
    compileSdk = flutter.compileSdkVersion
    ndkVersion = flutter.ndkVersion

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = JavaVersion.VERSION_17.toString()
    }

    defaultConfig {
        applicationId = brand("id", "com.example.crmagent")
        manifestPlaceholders["appName"] = brand("name", "CRM Agent")
        manifestPlaceholders["cleartext"] = brand("cleartext", "false")
        resValue("color", "brand", brand("accent", "#D9480F"))
        // What the Google Services plugin would add, so alerts also arrive while the app is closed.
        if (brand("appId").isNotEmpty()) {
            resValue("string", "google_app_id", brand("appId"))
            resValue("string", "google_api_key", brand("apiKey"))
            resValue("string", "gcm_defaultSenderId", brand("senderId"))
            resValue("string", "project_id", brand("projectId"))
        }
        minSdk = flutter.minSdkVersion
        targetSdk = flutter.targetSdkVersion
        versionCode = flutter.versionCode
        versionName = flutter.versionName
    }

    signingConfigs {
        if (signing.containsKey("storeFile")) create("release") {
            storeFile = file(signing.getProperty("storeFile"))
            storePassword = signing.getProperty("storePassword")
            keyAlias = signing.getProperty("keyAlias")
            keyPassword = signing.getProperty("keyPassword")
        }
    }
    buildTypes {
        release {
            // Without your own key it is signed for testing only, and the Play Store refuses it.
            signingConfig = signingConfigs.findByName("release") ?: signingConfigs.getByName("debug")
        }
        // The brand's icons replace the default ones.
        configureEach { sourceSets.getByName(name).res.srcDir(rootProject.file("../.brand/res")) }
    }
}

flutter {
    source = "../.."
}
