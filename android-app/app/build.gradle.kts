plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

/* The address the app opens. Change it here (or pass -PAPP_URL=...) when the live address changes. */
val appUrl = (project.findProperty("APP_URL") as String?) ?: "https://scholar-analytics-frontend.vercel.app/pages/login.html"
val buildNumber = (project.findProperty("BUILD_NUMBER") as String?)?.toIntOrNull() ?: 1

android {
    namespace = "ke.scholaranalytics.app"
    compileSdk = 34

    defaultConfig {
        applicationId = "ke.scholaranalytics.app"
        minSdk = 24
        targetSdk = 34
        versionCode = buildNumber
        versionName = "1.0.$buildNumber"
        buildConfigField("String", "APP_URL", "\"$appUrl\"")
    }

    signingConfigs {
        create("release") {
            storeFile = file("../signing/scholar-analytics.keystore")
            storePassword = "scholar-analytics"
            keyAlias = "scholar"
            keyPassword = "scholar-analytics"
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            signingConfig = signingConfigs.getByName("release")
        }
    }

    buildFeatures { buildConfig = true }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }
}

dependencies {
    implementation("androidx.core:core-ktx:1.13.1")
    implementation("androidx.appcompat:appcompat:1.7.0")
    implementation("androidx.webkit:webkit:1.11.0")
    implementation("com.squareup.okhttp3:okhttp:4.12.0")
    implementation("com.squareup.okhttp3:okhttp-dnsoverhttps:4.12.0")
}
