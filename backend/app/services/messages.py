"""SMS and email text in each user's language.

The web app translates its own screens (frontend/src/locales). Messages that leave the server,
SMS and email alerts, are written here instead, in the language saved on the user
(User.language, changed from the language picker in the app).

Indian scripts are sent as Unicode SMS, which fit 70 characters per part instead of 160,
so the texts are kept short.
"""

LANGUAGES = ("en", "hi", "bn", "mr", "ta", "te")

TEXT: dict[str, dict[str, str]] = {
    "en": {
        "head": "Spark Watch: {kind} ({severity}) at {where}.",
        "cost": " About {waste} {unit}/{period}, Rs {cost}/month.",
        "contact": " Meter {serial}. Please check and reply to the warden.",
        "subject": "Spark Watch: {kind} ({severity})",
        "test": "Spark Watch test message for {name}. Alerts will reach you here.",
        "kind_threshold": "Over limit", "kind_spike": "Spike", "kind_night": "Night-time use", "kind_leak": "Possible leak",
        "sev_critical": "critical", "sev_high": "high", "sev_medium": "medium", "sev_low": "low",
        "per_day": "day", "per_night": "night",
    },
    "hi": {
        "head": "Spark Watch: {where} में {kind} ({severity})।",
        "cost": " लगभग {waste} {unit}/{period}, Rs {cost}/माह।",
        "contact": " मीटर {serial}। कृपया जाँच करें और वार्डन को बताएं।",
        "subject": "Spark Watch: {kind} ({severity})",
        "test": "{name} के लिए Spark Watch टेस्ट संदेश। अलर्ट आपको यहीं मिलेंगे।",
        "kind_threshold": "सीमा से ज़्यादा", "kind_spike": "अचानक उछाल", "kind_night": "रात में खपत", "kind_leak": "संभावित लीक",
        "sev_critical": "गंभीर", "sev_high": "उच्च", "sev_medium": "मध्यम", "sev_low": "कम",
        "per_day": "दिन", "per_night": "रात",
    },
    "bn": {
        "head": "Spark Watch: {where}-এ {kind} ({severity})।",
        "cost": " প্রায় {waste} {unit}/{period}, Rs {cost}/মাস।",
        "contact": " মিটার {serial}। অনুগ্রহ করে দেখে ওয়ার্ডেনকে জানান।",
        "subject": "Spark Watch: {kind} ({severity})",
        "test": "{name}-এর জন্য Spark Watch পরীক্ষামূলক বার্তা। সতর্কবার্তা এখানেই আসবে।",
        "kind_threshold": "সীমার বেশি", "kind_spike": "হঠাৎ বৃদ্ধি", "kind_night": "রাতের ব্যবহার", "kind_leak": "সম্ভাব্য লিক",
        "sev_critical": "গুরুতর", "sev_high": "উচ্চ", "sev_medium": "মাঝারি", "sev_low": "কম",
        "per_day": "দিন", "per_night": "রাত",
    },
    "mr": {
        "head": "Spark Watch: {where} येथे {kind} ({severity}).",
        "cost": " सुमारे {waste} {unit}/{period}, Rs {cost}/महिना.",
        "contact": " मीटर {serial}. कृपया तपासा आणि वॉर्डनला कळवा.",
        "subject": "Spark Watch: {kind} ({severity})",
        "test": "{name} साठी Spark Watch चाचणी संदेश. अलर्ट तुम्हाला इथेच मिळतील.",
        "kind_threshold": "मर्यादेपेक्षा जास्त", "kind_spike": "अचानक वाढ", "kind_night": "रात्रीचा वापर", "kind_leak": "संभाव्य गळती",
        "sev_critical": "गंभीर", "sev_high": "उच्च", "sev_medium": "मध्यम", "sev_low": "कमी",
        "per_day": "दिवस", "per_night": "रात्र",
    },
    "ta": {
        "head": "Spark Watch: {where} இல் {kind} ({severity}).",
        "cost": " சுமார் {waste} {unit}/{period}, Rs {cost}/மாதம்.",
        "contact": " மீட்டர் {serial}. தயவுசெய்து சரிபார்த்து வார்டனிடம் தெரிவிக்கவும்.",
        "subject": "Spark Watch: {kind} ({severity})",
        "test": "{name} க்கான Spark Watch சோதனைச் செய்தி. எச்சரிக்கைகள் இங்கே வரும்.",
        "kind_threshold": "வரம்பை மீறியது", "kind_spike": "திடீர் உயர்வு", "kind_night": "இரவு நேர பயன்பாடு", "kind_leak": "கசிவு இருக்கலாம்",
        "sev_critical": "மிக அவசரம்", "sev_high": "அதிகம்", "sev_medium": "நடுத்தரம்", "sev_low": "குறைவு",
        "per_day": "நாள்", "per_night": "இரவு",
    },
    "te": {
        "head": "Spark Watch: {where} లో {kind} ({severity}).",
        "cost": " సుమారు {waste} {unit}/{period}, Rs {cost}/నెల.",
        "contact": " మీటర్ {serial}. దయచేసి తనిఖీ చేసి వార్డెన్‌కు తెలియజేయండి.",
        "subject": "Spark Watch: {kind} ({severity})",
        "test": "{name} కోసం Spark Watch పరీక్ష సందేశం. హెచ్చరికలు మీకు ఇక్కడే వస్తాయి.",
        "kind_threshold": "పరిమితి మించింది", "kind_spike": "ఆకస్మిక పెరుగుదల", "kind_night": "రాత్రి వినియోగం", "kind_leak": "లీక్ కావచ్చు",
        "sev_critical": "అత్యవసరం", "sev_high": "ఎక్కువ", "sev_medium": "మధ్యస్థం", "sev_low": "తక్కువ",
        "per_day": "రోజు", "per_night": "రాత్రి",
    },
}


def text(lang: str | None, key: str, **values) -> str:
    """One message part in `lang`, filled with `values`. Falls back to English, then to the key itself.

    Keys: head, cost, contact, subject, test; kind_<alert kind>, sev_<severity>, per_<day|night>.
    """
    table = TEXT.get(lang or "en", TEXT["en"])
    return table.get(key, TEXT["en"].get(key, key)).format(**values)
