# Pocket Calendar Release shrinking (R8 full mode)

-keepattributes SourceFile,LineNumberTable
-renamesourcefileattribute SourceFile

-keepclassmembers class com.getcapacitor.** {
    @android.webkit.JavascriptInterface <methods>;
}

-keep @com.getcapacitor.annotation.CapacitorPlugin public class * {
    @com.getcapacitor.PluginMethod public <methods>;
    @com.getcapacitor.annotation.PermissionCallback <methods>;
    @com.getcapacitor.annotation.ActivityCallback <methods>;
}
-keep public class * extends com.getcapacitor.Plugin { *; }

-keepclassmembers class com.pocket.calendar.MainActivity {
    public void applySystemBars(boolean);
}

-dontwarn javax.annotation.**
-dontwarn org.checkerframework.**
