const fs = require('fs');
const FormData = require('form-data');
require('dotenv').config();

const WABA_ID = process.env.WHATSAPP_BUSINESS_ACCOUNT_ID;
const ACCESS_TOKEN = process.env.WHATSAPP_ACCESS_TOKEN;
const API_VERSION = process.env.WHATSAPP_API_VERSION || 'v22.0';
const BASE_URL = `https://graph.facebook.com/${API_VERSION}`;

async function deployFlow() {
  console.log(`Starting deployment for WABA_ID: ${WABA_ID}`);
  
  // 1. Create Flow
  console.log('1. Creating Flow...');
  const createRes = await fetch(`${BASE_URL}/${WABA_ID}/flows`, {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${ACCESS_TOKEN}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      name: 'Yumi_Bot_Menu_Flow_' + Date.now(),
      categories: ['OTHER']
    })
  });
  
  const createData = await createRes.json();
  if (!createRes.ok) {
    console.error('Error creating flow:', JSON.stringify(createData, null, 2));
    return;
  }
  
  const flowId = createData.id;
  console.log(`✅ Flow created! ID: ${flowId}`);
  
  // 2. Upload JSON Asset
  console.log('\n2. Uploading flow.json...');
  const form = new FormData();
  form.append('name', 'flow.json');
  form.append('asset_type', 'FLOW_JSON');
  form.append('file', fs.createReadStream('./src/flow.json'));

  const uploadRes = await fetch(`${BASE_URL}/${flowId}/assets`, {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${ACCESS_TOKEN}`,
      ...form.getHeaders() // Important for multipart/form-data boundary
    },
    body: form
  });

  const uploadData = await uploadRes.json();
  if (!uploadRes.ok) {
    console.error('Error uploading asset:', JSON.stringify(uploadData, null, 2));
    return;
  }
  console.log('✅ Asset uploaded successfully!');
  
  // 3. Publish Flow
  console.log('\n3. Publishing flow...');
  const publishRes = await fetch(`${BASE_URL}/${flowId}/publish`, {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${ACCESS_TOKEN}`
    }
  });

  const publishData = await publishRes.json();
  if (!publishRes.ok) {
    console.error('Error publishing flow:', JSON.stringify(publishData, null, 2));
    console.log('\n⚠️ Flow is still in Draft. You can test it by using mode="draft" in sendFlowMessage');
  } else {
    console.log('✅ Flow published successfully!');
  }
  
  console.log('\n=============================================');
  console.log(`🎉 SUCCESS! Your FLOW_ID is: ${flowId}`);
  console.log('Please add this to your .env file:');
  console.log(`WHATSAPP_FLOW_ID=${flowId}`);
  console.log('=============================================');
}

deployFlow().catch(console.error);
