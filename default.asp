    <!DOCTYPE html>
    <html>
    <head>
    <title>Classic ASP Example</title>
    </head>
    <body>

    <h1>Welcome!</h1>

    <%
    ' This is a VBScript code block
    Dim userName
    userName = "Guest"

    ' Check if a name was passed in the query string
    If Request.QueryString("name") <> "" Then
        userName = Request.QueryString("name")
    End If

    Response.Write "<p>Hello, " & userName & "!</p>"

    ' Display the current server time
    Response.Write "<p>The current server time is: " & Now() & "</p>"
    %>

    <p>This is static HTML content.</p>

    </body>
    </html>